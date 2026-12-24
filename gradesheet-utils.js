(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.GradeSheetUtils = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DEFAULT_INSTITUTION = {
        name: 'BRAC University',
        addressLines: [
            'Kha 224, Bir Uttam Rafiqul Islam Avenue',
            'Merul Badda, Dhaka 1212.'
        ]
    };

    const GRADE_SCALE = [
        { letter: 'A', points: 4.00 },
        { letter: 'A-', points: 3.70 },
        { letter: 'B+', points: 3.30 },
        { letter: 'B', points: 3.00 },
        { letter: 'B-', points: 2.70 },
        { letter: 'C+', points: 2.30 },
        { letter: 'C', points: 2.00 },
        { letter: 'C-', points: 1.70 },
        { letter: 'D+', points: 1.30 },
        { letter: 'D', points: 1.00 },
        { letter: 'F', points: 0.00 }
    ];

    function pointsToLetter(points) {
        let best = GRADE_SCALE[0];
        let bestDiff = Math.abs(points - best.points);
        for (let i = 1; i < GRADE_SCALE.length; i++) {
            const diff = Math.abs(points - GRADE_SCALE[i].points);
            if (diff < bestDiff) {
                best = GRADE_SCALE[i];
                bestDiff = diff;
            }
        }
        return best.letter;
    }

    // Two decimals, halves up, the way BRACU prints a CGPA. The toFixed(6) step
    // removes binary noise first: 2.3 * 100 is 229.99999999999997 in floating point.
    function roundGpa(value) {
        return Math.round(Number((value * 100).toFixed(6))) / 100;
    }

    const PREP_COURSES = ['MAT091', 'MAT092', 'ENG091'];

    // A failed course is printed with 0.00 credits, so its real weight has to be
    // assumed before it can count toward the CGPA.
    function getStandardCredits(courseCode) {
        return /^(CSE|EEE|ECE|PHY|CHE)\d{3}L$/.test(courseCode) ? 1 : 3;
    }

    /** Build a course from one parsed row, or null when the numbers are out of range. */
    function createCourse({ courseCode, title = '', grade = '', semesterName = null, credits, gradePoints, retakeText = '', creditsKnown = false }) {
        // Zeros mean an F only if the letter agrees: W, I and P are printed as zeros too.
        const letter = /^[A-Z]/i.exec(grade);
        const assumedCredits = !creditsKnown && credits === 0 && gradePoints === 0 &&
            !PREP_COURSES.includes(courseCode) &&
            (!letter || letter[0].toUpperCase() === 'F');
        if (assumedCredits) credits = getStandardCredits(courseCode);

        const inRange = credits >= 0 && credits <= 10 && gradePoints >= 0 && gradePoints <= 4;
        if (!inRange) return null;

        const hasRP = /\bRP\b/i.test(retakeText);
        const hasRT = /\bRT\b/i.test(retakeText);
        return {
            courseCode, title, grade, semesterName, credits, gradePoints,
            originalPoints: gradePoints,
            assumedCredits,
            retakeType: [hasRP && 'RP', hasRT && 'RT'].filter(Boolean).join('/') || null
        };
    }

    /**
     * Keep the attempt that counts, following BRACU's policy: after an F the best
     * grade counts (retake, RT); otherwise the latest one does (repeat, RP).
     * Attempts must be in the order they were taken.
     * An attempt with no credits (withdrawn) never hides one that has them.
     */
    function pickAttempts(attempts) {
        const byCode = new Map();
        for (const next of attempts) {
            const kept = byCode.get(next.courseCode);
            let replace = true;
            if (kept) {
                const isRetake = next.retakeType === 'RT' || kept.gradePoints === 0;
                if ((kept.credits > 0) !== (next.credits > 0)) replace = next.credits > 0;
                else if (isRetake) replace = next.gradePoints >= kept.gradePoints;
                else if (kept.retakeType && !next.retakeType) replace = false;
            }
            if (replace) byCode.set(next.courseCode, next);
        }
        return [...byCode.values()];
    }

    const FULL_COURSE_CODE = /^[A-Z]{2,4}\d{3}[A-Z]?[A-Z0-9]?$/;
    const COURSE_CODE_PATTERN = /^([A-Z]{2,4}\d{3}[A-Z]?[A-Z0-9]?)/;
    const HEADER_KEYWORDS = [
        'SEMESTER:', 'Course No', 'Student ID', 'Name', 'GRADE SHEET',
        'BRAC University', 'Page ', 'UNOFFICIAL COPY', 'CUMULATIVE',
        'Credits Attempted', 'PROGRAM:'
    ];

    function parseStudentIdLine(line) {
        const m = line.match(/^Student ID\s*:\s*(\S+)\s*(.*)$/i);
        if (!m) return null;
        return { id: m[1].trim(), programType: (m[2] || '').trim() };
    }

    function parseNameLine(line) {
        // pdf.js's own text-extraction joins same-line items with exactly one
        // space regardless of their visual column gap, so this must not
        // require 2+ spaces before "PROGRAM:" (a `pdftotext -layout`-only
        // assumption that doesn't hold for the app's real extracted text).
        const m = line.match(/^Name\s*:\s*(.+?)(?:\s+PROGRAM:\s*(.*))?$/i);
        if (!m) return null;
        return { name: m[1].trim(), programStart: (m[2] || '').trim() };
    }

    function parseSemesterHeader(line) {
        const m = line.match(/^SEMESTER:\s*(.+)$/i);
        return m ? m[1].trim() : null;
    }

    function isPlainContinuationLine(line) {
        if (!line) return false;
        if (/\d[./-]\d/.test(line)) return false; // figures or a date, not a title
        return !HEADER_KEYWORDS.some(k => line.includes(k));
    }

    function parseCourseLine(line) {
        const codeMatch = line.match(COURSE_CODE_PATTERN);
        if (!codeMatch) return null;
        const numberMatches = [...line.matchAll(/\d+\.\d+/g)];
        if (numberMatches.length < 2) return null;
        // Credits and points are the last two: a title can hold a number too ("WEB 2.0").
        const first = numberMatches[numberMatches.length - 2];
        const last = numberMatches[numberMatches.length - 1];
        const title = line.slice(codeMatch[0].length, first.index).trim().replace(/\s+/g, ' ');
        const grade = line.slice(first.index + first[0].length, last.index).trim();
        return {
            courseCode: codeMatch[1], title, grade,
            credits: parseFloat(first[0]),
            gradePoints: parseFloat(last[0]),
            retakeText: line.slice(first.index)
        };
    }

    /**
     * An F is printed with 0.00 credits, but the semester's "Credits Attempted"
     * includes it. With a single F, attempted minus earned is its real weight.
     * Trusted only if the courses read add up to the printed "Credits Earned".
     */
    function settleAssumedCredits(courses, attempted, earned) {
        const assumed = courses.filter(c => c.assumedCredits);
        const withdrawn = courses.some(c => /^[WI]\b/.test(c.grade)); // may be in the total too
        const known = courses.reduce((sum, c) => sum + (c.assumedCredits ? 0 : c.credits), 0);
        const rest = attempted - earned;
        if (assumed.length === 1 && !withdrawn && known === earned && rest >= 0.5 && rest <= 10) {
            Object.assign(assumed[0], { credits: rest, assumedCredits: false });
        }
    }

    function parseGradeSheet(text) {
        const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
        const gradeSheetInfo = {
            student: { id: '', name: '', programType: '', program: '' },
            institution: {
                name: DEFAULT_INSTITUTION.name,
                addressLines: DEFAULT_INSTITUTION.addressLines.slice()
            },
            semesterOrder: [],
            printedCGPA: null
        };
        const attempts = [];
        let currentSemesterName = null;
        let collectingProgram = false;
        let programParts = [];
        // Holds an "orphan" line - text that matched none of the recognized
        // patterns below - so it can be attached to whatever recognized line
        // comes next. Real BRACU gradesheets (per pdf.js's own Y-coordinate
        // line grouping, not `pdftotext -layout`) split some two-column
        // header rows onto separate lines (programType lands on its own line
        // immediately before "Student ID :") and wrap a two-line course title
        // AROUND its own code+numbers line: [title line 1] / [code+numbers,
        // no title text] / [title line 2]. Both cases are "an unclaimed plain
        // line immediately preceding the line that actually needs it".
        let pendingPlainLine = '';

        const finalizeProgram = () => {
            if (collectingProgram) {
                gradeSheetInfo.student.program = programParts.join(' ').trim();
                collectingProgram = false;
            }
        };

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];

            const idMatch = parseStudentIdLine(line);
            if (idMatch) {
                gradeSheetInfo.student.id = idMatch.id;
                gradeSheetInfo.student.programType = idMatch.programType || pendingPlainLine;
                pendingPlainLine = '';
                continue;
            }

            const nameMatch = parseNameLine(line);
            if (nameMatch) {
                gradeSheetInfo.student.name = nameMatch.name;
                programParts = nameMatch.programStart ? [nameMatch.programStart] : [];
                collectingProgram = true;
                pendingPlainLine = '';
                continue;
            }

            const semesterName = parseSemesterHeader(line);
            if (semesterName) {
                finalizeProgram();
                currentSemesterName = semesterName;
                pendingPlainLine = '';
                if (!gradeSheetInfo.semesterOrder.includes(semesterName)) {
                    gradeSheetInfo.semesterOrder.push(semesterName);
                }
                continue;
            }

            const attempted = line.match(/^SEMESTER\s+Credits Attempted\s+(\d+\.\d+)\s+Credits Earned\s+(\d+\.\d+)/i);
            if (attempted) {
                settleAssumedCredits(
                    attempts.filter(c => c && c.semesterName === currentSemesterName),
                    parseFloat(attempted[1]), parseFloat(attempted[2]));
            }
            const printed = line.match(/^CUMULATIVE\b.*\bCGPA\s+(\d\.\d+)/i);
            if (printed) gradeSheetInfo.printedCGPA = parseFloat(printed[1]); // the last one stands

            if (collectingProgram) {
                if (isPlainContinuationLine(line)) {
                    programParts.push(line);
                    continue;
                }
                finalizeProgram();
            }

            const course = parseCourseLine(line);
            if (course) {
                let title = course.title;
                if (!title) {
                    // Title-less code+numbers line means the row's title
                    // wrapped to two lines flanking it: the orphan line that
                    // preceded it is the first half, and (if present) the
                    // very next line is the second half. A course whose
                    // title already fits inline never needs either flank -
                    // only look here when the inline title came back empty,
                    // so a complete one-line title (e.g. the course right
                    // before a wrapped one) never steals its neighbor's text.
                    title = pendingPlainLine;
                    const next = lines[i + 1];
                    if (next && isPlainContinuationLine(next) && !parseCourseLine(next)) {
                        title = title ? `${title} ${next}`.trim() : next;
                        i++;
                    }
                }
                pendingPlainLine = '';
                attempts.push(createCourse({ ...course, title, semesterName: currentSemesterName }));
                continue;
            }

            pendingPlainLine = isPlainContinuationLine(line) ? line : '';
        }

        finalizeProgram();

        // Some PDFs put every cell on its own line. Cut the text at each course
        // code instead, and stop before a semester's summary figures.
        if (!attempts.some(Boolean)) {
            const flat = text.replace(/\s+/g, ' ');
            for (const chunk of flat.split(/(?=\b[A-Z]{2,4}\d{3})/)) {
                const course = parseCourseLine(chunk.split(/\b(?:SEMESTER|CUMULATIVE)\b/)[0].trim());
                if (course) attempts.push(createCourse(course));
            }
        }

        return { gradeSheetInfo, courses: pickAttempts(attempts.filter(Boolean)) };
    }

    /** Find the column of each field in a header row, or null if it is not one. */
    function findHeaderColumns(row) {
        const cells = Array.from(row, cell => String(cell ?? '').toLowerCase().trim());
        const columns = {
            code: cells.findIndex(c => c.includes('course') && /code|no\b/.test(c)),
            credits: cells.findIndex(c => c.includes('credit')),
            points: cells.findIndex(c => c.includes('grade') && c.includes('point')),
            title: cells.findIndex(c => c.includes('title')),
            grade: cells.indexOf('grade'),
            semester: cells.indexOf('semester'),
            type: cells.indexOf('type')
        };
        return columns.code >= 0 && columns.credits >= 0 && columns.points >= 0 ? columns : null;
    }

    /** "cse-110 (RP)" is CSE110. */
    const cleanCode = (value) => String(value ?? '').toUpperCase()
        .replace(/\(.*?\)|\b(?:RP|RT)\b|[\s-]+/g, '');

    /** Read courses from spreadsheet rows (an array of arrays). */
    function parseSheetRows(rows) {
        let columns = null;
        let firstRow = 0;
        for (let i = 0; i < Math.min(20, rows.length) && !columns; i++) {
            columns = findHeaderColumns(rows[i] || []);
            firstRow = i + 1;
        }
        // No header: expect code, credits, points side by side.
        for (let i = 0; i < Math.min(20, rows.length) && !columns; i++) {
            const code = (rows[i] || []).slice(0, 3).findIndex(cell => FULL_COURSE_CODE.test(cleanCode(cell)));
            if (code >= 0) {
                columns = { code, credits: code + 1, points: code + 2, title: -1, grade: -1, semester: -1, type: -1 };
                firstRow = i;
            }
        }

        const attempts = [];
        const semesterOrder = [];
        let skipped = 0; // rows that look like a course but cannot be used
        if (columns) {
            for (const row of rows.slice(firstRow)) {
                const courseCode = cleanCode(row?.[columns.code]);
                if (!FULL_COURSE_CODE.test(courseCode)) {
                    if (/^[A-Z]{2,}\d{2,}/.test(courseCode)) skipped++;
                    continue;
                }
                const text = (column) => String(row[column] ?? '').trim();
                const semesterName = text(columns.semester) || null;
                const course = createCourse({
                    courseCode,
                    title: text(columns.title),
                    grade: text(columns.grade),
                    semesterName,
                    credits: parseFloat(row[columns.credits]),
                    gradePoints: parseFloat(row[columns.points]),
                    retakeText: `${row[columns.code]} ${text(columns.grade)} ${text(columns.type)}`,
                    creditsKnown: text(columns.type) !== '' // our own export: a zero there was meant
                });
                if (!course) {
                    skipped++;
                    continue;
                }
                attempts.push(course);
                if (semesterName && !semesterOrder.includes(semesterName)) semesterOrder.push(semesterName);
            }
        }
        return { gradeSheetInfo: { student: {}, semesterOrder }, courses: pickAttempts(attempts), skipped };
    }

    /**
     * Letter for some points. The printed letter is used only where points alone
     * cannot tell: A+ is also 4.00, and P, W or I are zeros that are not an F.
     */
    function letterFor(course, points = course.gradePoints) {
        const printed = points === course.originalPoints && /^[A-Z]\+?/.exec(course.grade || '')?.[0];
        if (points === 4 && printed === 'A+') return printed;
        if (points === 0 && /^[G-Z]/.test(printed)) return printed;
        return pointsToLetter(points);
    }

    /**
     * Courses worth retaking, by how much the CGPA gains if each ended at `points`.
     * Leaves out courses already changed on the sheet and ones only planned.
     */
    function rankRetakes(courses, points) {
        const { credits } = summarize(courses);
        return courses
            .filter(c => c.credits > 0 && c.gradePoints < points && c.gradePoints === c.originalPoints && !c.isPlanned)
            .map(course => ({ course, gain: course.credits * (points - course.gradePoints) / credits }))
            .sort((a, b) => b.gain - a.gain);
    }

    /**
     * Average needed over `creditsLeft` for a CGPA printed as `target`, the lowest
     * letter that gives it, and the CGPA that straight A's would give.
     */
    function planTarget(courses, target, creditsLeft) {
        const { credits, cgpa } = summarize(courses);
        const total = credits + creditsLeft;
        const exact = ((target - 0.005) * total - cgpa * credits) / creditsLeft; // half a hundredth rounds up
        const needed = Math.max(0, Math.ceil(Number((exact * 100).toFixed(6))) / 100);
        return {
            needed,
            letter: GRADE_SCALE.filter(g => g.points > 0 && g.points >= needed).pop()?.letter,
            best: roundGpa((cgpa * credits + 4 * creditsLeft) / total)
        };
    }

    /** Group courses by semester, in the order the grade sheet lists them. */
    function groupCourses(courses, semesterOrder = []) {
        const groups = semesterOrder
            .map(name => ({ name, courses: courses.filter(c => c.semesterName === name) }))
            .filter(group => group.courses.length > 0);
        const rest = courses.filter(c => !semesterOrder.includes(c.semesterName));
        if (rest.length > 0) {
            groups.push({ name: groups.length > 0 ? 'ADDITIONAL COURSES' : 'COURSES', courses: rest });
        }
        return groups;
    }

    function summarize(courses) {
        const sum = (pick) => courses.reduce((total, course) => total + pick(course), 0);
        const credits = sum(c => c.credits);
        return {
            courses: courses.length,
            creditCourses: courses.filter(c => c.credits > 0).length,
            credits,
            earned: sum(c => (c.gradePoints > 0 ? c.credits : 0)),
            cgpa: credits > 0 ? sum(c => c.credits * c.gradePoints) / credits : 0
        };
    }

    function computeSummaries(semesters) {
        let cumAttempted = 0, cumEarned = 0, cumQualityPoints = 0;

        return semesters.map((sem) => {
            let semAttempted = 0, semEarned = 0, semQP = 0;

            sem.courses.forEach((c) => {
                const earned = Number(c.credits) || 0;
                const attempted = c.attempted != null ? Number(c.attempted) : earned;
                semAttempted += attempted;
                semEarned += earned;
                semQP += attempted * Number(c.points);
            });

            cumAttempted += semAttempted;
            cumEarned += semEarned;
            cumQualityPoints += semQP;

            const auto = {
                semAttempted, semEarned,
                gpa: roundGpa(semAttempted > 0 ? semQP / semAttempted : 0),
                cumAttempted, cumEarned,
                cgpa: roundGpa(cumAttempted > 0 ? cumQualityPoints / cumAttempted : 0)
            };
            return { ...sem, summary: { ...auto, ...(sem.summary || {}) } };
        });
    }

    function buildGradeSheetData(gradeSheetInfo, courses) {
        const info = gradeSheetInfo || null;
        const student = (info && info.student && info.student.id)
            ? info.student
            : { id: '', name: 'Student', programType: '', program: '' };
        const institution = (info && info.institution) || DEFAULT_INSTITUTION;
        const groups = groupCourses(courses, info ? info.semesterOrder : []);
        const semesters = computeSummaries(groups.map(group => ({
            name: group.name,
            courses: group.courses.map(course => ({
                code: course.courseCode,
                title: course.title,
                credits: course.gradePoints > 0 ? course.credits : 0, // a failed course earns nothing
                attempted: course.credits,
                grade: letterFor(course),
                points: course.gradePoints
            }))
        })));

        return {
            institution,
            documentTitle: 'GRADE SHEET',
            copyType: 'UNOFFICIAL COPY',
            watermarkText: 'UNOFFICIAL',
            student,
            semesters
        };
    }

    return {
        cleanCode,
        roundGpa,
        createCourse,
        parseGradeSheet,
        parseSheetRows,
        letterFor,
        pointsToLetter,
        rankRetakes,
        planTarget,
        groupCourses,
        summarize,
        buildGradeSheetData
    };
});
