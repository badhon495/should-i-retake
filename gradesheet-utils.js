(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.GradeSheetUtils = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // BRACU's scale since Fall 2020. A+ is worth 4.00 too, so points alone read as A.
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
        { letter: 'D-', points: 0.70 },
        { letter: 'F', points: 0.00 }
    ];

    // Credits to graduate, from BRACU's program pages and admissions FAQ (December 2026).
    // The last field is how the sheet names the subject after "BACHELOR OF SCIENCE IN" and the like.
    const PROGRAMS = [
        ['Computer Science and Engineering', 'BACHELOR', 'BSc in Computer Science', 124, 'COMPUTER SCIENCE'],
        ['Computer Science and Engineering', 'BACHELOR', 'BSc in Computer Science and Engineering', 136, 'COMPUTER SCIENCE AND ENGINEERING'],
        ['Computer Science and Engineering', 'MASTER', 'MSc or MEng in Computer Science and Engineering', 36, 'COMPUTER SCIENCE AND ENGINEERING'],
        ['Electrical and Electronic Engineering', 'BACHELOR', 'BSc in Electrical and Electronic Engineering', 136, 'ELECTRICAL AND ELECTRONIC ENGINEERING', 'ELECTRICAL AND ELECTRONICS ENGINEERING'],
        ['Electrical and Electronic Engineering', 'BACHELOR', 'BSc in Electronic and Communication Engineering', 136, 'ELECTRONIC AND COMMUNICATION ENGINEERING', 'ELECTRONICS AND COMMUNICATION ENGINEERING'],
        ['Electrical and Electronic Engineering', 'MASTER', 'MSc in Electrical and Electronic Engineering', 36, 'ELECTRICAL AND ELECTRONIC ENGINEERING', 'ELECTRICAL AND ELECTRONICS ENGINEERING'],
        ['Mathematics and Physical Sciences', 'BACHELOR', 'BSc in Physics', 132, 'PHYSICS'],
        ['Mathematics and Physical Sciences', 'BACHELOR', 'BSc in Applied Physics and Electronics', 130, 'APPLIED PHYSICS AND ELECTRONICS'],
        ['Mathematics and Physical Sciences', 'BACHELOR', 'BSc in Mathematics', 127, 'MATHEMATICS'],
        ['Life Sciences', 'BACHELOR', 'BSc in Biotechnology', 136, 'BIOTECHNOLOGY'],
        ['Life Sciences', 'BACHELOR', 'BSc in Microbiology', 136, 'MICROBIOLOGY'],
        ['Life Sciences', 'MASTER', 'MSc in Biotechnology', 36, 'BIOTECHNOLOGY'],
        ['BRAC Business School', 'BACHELOR', 'BBA', 130, 'BUSINESS ADMINISTRATION'],
        ['BRAC Business School', 'MASTER', 'MBA', 60, 'BUSINESS ADMINISTRATION'],
        ['BRAC Business School', 'EXECUTIVE MASTER', 'Executive MBA', 45, 'BUSINESS ADMINISTRATION'],
        ['Economics and Social Sciences', 'BACHELOR', 'BSS in Economics', 120, 'ECONOMICS'],
        ['Economics and Social Sciences', 'BACHELOR', 'BSS in Anthropology', 120, 'ANTHROPOLOGY'],
        ['Economics and Social Sciences', 'MASTER', 'MSc in Applied Economics', 36, 'APPLIED ECONOMICS'],
        ['English and Humanities', 'BACHELOR', 'BA in English', 120, 'ENGLISH'],
        ['English and Humanities', 'MASTER', 'MA in English', 36, 'ENGLISH'],
        ['Architecture and Design', 'BACHELOR', 'Bachelor of Architecture', 207, 'ARCHITECTURE'],
        ['Architecture and Design', 'MASTER', 'Master in Disaster Management', 36, 'DISASTER MANAGEMENT'],
        ['Pharmacy', 'BACHELOR', 'Bachelor of Pharmacy', 164, 'PHARMACY'],
        ['Law', 'BACHELOR', 'LLB', 135, 'LAWS', 'LAW'],
        ['Law', 'MASTER', 'LLM', 40, 'LAWS', 'LAW'],
        ['Languages', 'BACHELOR', 'BA in Applied English Language Studies', 132, 'APPLIED ENGLISH LANGUAGE STUDIES'],
        ['Languages', 'MASTER', 'MA in TESOL', 39, 'TESOL'],
        ['Public Health', 'MASTER', 'Master of Public Health', 51, 'PUBLIC HEALTH'],
        ['Governance and Development', 'MASTER', 'Master of Development Studies', 45, 'DEVELOPMENT STUDIES'],
        ['Governance and Development', 'MASTER', 'MA in Governance and Development', 36, 'GOVERNANCE AND DEVELOPMENT'],
        ['Governance and Development', 'MASTER', 'Master in Procurement and Supply Management', 48, 'PROCUREMENT AND SUPPLY MANAGEMENT'],
        ['Educational Development', 'MASTER', 'MSc in Early Childhood Development', 36, 'EARLY CHILDHOOD DEVELOPMENT'],
        ['Educational Development', 'MASTER', 'MEd in Educational Leadership', 36, 'EDUCATIONAL LEADERSHIP AND SCHOOL IMPROVEMENT']
    ].map(([department, level, name, credits, ...subjects]) => ({ department, level, name, credits, subjects }));

    /** The program a grade sheet names, or null. Only an exact name counts: a cut-off one could be another degree. */
    function findProgram(text) {
        const plain = String(text ?? '').toUpperCase().replace(/&/g, ' AND ')
            .replace(/\(.*?\)|\bHON(?:OU?R)?S\b|\./g, ' ').replace(/\s+/g, ' ').trim();
        const m = /^(BACHELOR|MASTER|EXECUTIVE MASTER)S? (?:OF|IN) (?:(?:SCIENCE|ARTS|SOCIAL SCIENCES?|ENGINEERING|EDUCATION) IN )?(.+)$/.exec(plain);
        return (m && PROGRAMS.find(p => p.level === m[1] && p.subjects.includes(m[2]))) || null;
    }

    /** Where a bachelor's CGPA stands on BRACU's honours and probation lines. */
    function standing(cgpa) {
        const levels = [['Highest Distinction', 3.8], ['High Distinction', 3.65], ['Distinction', 3.5]];
        const now = roundGpa(cgpa);
        const reached = levels.find(([, from]) => now >= from);
        const next = levels.filter(([, from]) => now < from).pop();
        const gap = next && `${(next[1] - now).toFixed(2)} below ${next[0]} (${next[1].toFixed(2)})`;
        if (now < 2) return `Below 2.00, which means probation. ${(2 - now).toFixed(2)} to go.`;
        if (!reached) return `${gap}.`;
        return next ? `${reached[0]}, and ${gap}.` : `${reached[0]}, the top level.`;
    }

    /** The BRACU grade closest to some points. Exactly in the middle, the lower one. */
    function closestGrade(points) {
        const gap = (grade) => Number(Math.abs(points - grade.points).toFixed(6));
        return GRADE_SCALE.reduce((best, grade) => (gap(grade) <= gap(best) ? grade : best));
    }

    const pointsToLetter = (points) => closestGrade(points).letter;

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
        grade = grade.toUpperCase(); // an edited spreadsheet can say "w"
        // Zeros mean an F only if the letter agrees: W, I and P are printed as zeros too.
        const letter = /^[A-Z]/.exec(grade);
        const assumedCredits = !creditsKnown && credits === 0 && gradePoints === 0 &&
            !PREP_COURSES.includes(courseCode) &&
            (!letter || letter[0] === 'F');
        if (assumedCredits) credits = getStandardCredits(courseCode);

        const inRange = credits >= 0 && credits <= 10 && gradePoints >= 0 && gradePoints <= 4;
        if (!inRange) return null;

        const hasRP = /\bRP\b/i.test(retakeText);
        const hasRT = /\bRT\b/i.test(retakeText);
        return {
            courseCode, title, grade, semesterName, credits, gradePoints,
            originalPoints: gradePoints,
            assumedCredits,
            retakeType: [hasRP && 'RP', hasRT && 'RT'].filter(Boolean).join('/') || null,
            replaced: /\bNT\b/i.test(retakeText)
        };
    }

    /**
     * Keep the attempt that counts, following BRACU's policy: after an F the best
     * grade counts (retake, RT); otherwise the latest one does (repeat, RP).
     * The best repeat used to count, so the sheet's own mark comes first: NT is an
     * attempt that BRACU replaced.
     * Attempts must be in the order they were taken.
     * An attempt that does not count (withdrawn) never hides one that does.
     */
    function pickAttempts(attempts) {
        const byCode = new Map();
        for (const next of attempts) {
            const kept = byCode.get(next.courseCode);
            let replace = true;
            if (kept) {
                const isRetake = next.retakeType === 'RT' || kept.gradePoints === 0;
                if ((weight(kept) > 0) !== (weight(next) > 0)) replace = weight(next) > 0;
                else if (kept.replaced !== next.replaced) replace = kept.replaced;
                else if (isRetake) replace = next.gradePoints >= kept.gradePoints;
            }
            if (!replace) continue;
            byCode.delete(next.courseCode); // so it is listed where this attempt was, not the first one
            byCode.set(next.courseCode, next);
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
        const ungraded = courses.some(c => printedCode(c) && printedCode(c) !== 'P'); // may be in the total too
        const known = courses.reduce((sum, c) => sum + (c.assumedCredits ? 0 : c.credits), 0);
        const rest = attempted - earned;
        if (assumed.length === 1 && !ungraded && known === earned && rest >= 0.5 && rest <= 10) {
            Object.assign(assumed[0], { credits: rest, assumedCredits: false });
        }
    }

    function parseGradeSheet(text) {
        const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
        const gradeSheetInfo = {
            student: { id: '', name: '', programType: '', program: '' },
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

    /** "cse-110" is CSE110. */
    const cleanCode = (value) => String(value ?? '').toUpperCase().replace(/[\s-]+/g, '');

    /** Read courses from the rows of an Excel file made by this site, which the student may have edited. */
    function parseSheetRows([header = [], ...rows]) {
        const names = Array.from(header, cell => String(cell ?? '').trim().toLowerCase());
        const columns = {
            code: names.indexOf('course code'),
            credits: names.findIndex(name => name.startsWith('credits')), // "Credits Earned" in older files
            points: names.indexOf('grade points'),
            grade: names.indexOf('grade'),
            title: names.indexOf('course title'),
            semester: names.indexOf('semester'),
            type: names.indexOf('type')
        };
        const attempts = [];
        let semesterOrder = [];
        let skipped = 0; // rows that look like a course but cannot be used
        for (const row of rows) {
            const text = (column) => String(row[columns[column]] ?? '').trim();
            const number = (column) => parseFloat(text(column).replace(',', '.')); // "3,70"
            const courseCode = cleanCode(text('code'));
            const semesterName = text('semester').toUpperCase().replace(/\s+/g, ' ') || null;
            const course = FULL_COURSE_CODE.test(courseCode) ? createCourse({
                courseCode,
                title: text('title'),
                grade: text('grade'),
                semesterName,
                credits: number('credits'),
                gradePoints: number('points'),
                retakeText: text('type'),
                creditsKnown: true // a zero there was meant
            }) : null;
            if (course) {
                attempts.push(course);
                if (semesterName) semesterOrder = addSemester(semesterOrder, semesterName);
            } else if (/^[A-Z]{2,}\d{2,}/.test(courseCode)) skipped++;
        }
        return { gradeSheetInfo: { student: {}, semesterOrder }, courses: pickAttempts(attempts), skipped };
    }

    /**
     * What a sheet prints when it is not a grade, or null: P pass, W withdrawn, I incomplete,
     * AU audit, R retaken. An unknown one is treated the same way, instead of as an F.
     */
    function printedCode(course) {
        const code = /^[A-Z]+[+-]?/.exec(course.grade || '')?.[0];
        return !code || code === 'A+' || GRADE_SCALE.some(({ letter }) => letter === code) ? null : code;
    }

    /**
     * Letter for some points. What the sheet printed is used only where points alone
     * cannot tell: A+ is also 4.00, and a P, W or I can come with any points.
     */
    function letterFor(course, points = course.gradePoints) {
        // Chosen by hand: A or A+, or a grade in place of a printed code with the same points.
        const picked = course.pickedLetter;
        if (picked && points === (GRADE_SCALE.find(({ letter }) => letter === picked)?.points ?? 4)) return picked;
        if (points === course.originalPoints) {
            if (printedCode(course)) return printedCode(course);
            if (points === 4 && /^A\+/.test(course.grade)) return 'A+';
        }
        return pointsToLetter(points);
    }

    /** Whether the course has no grade right now, only a code such as P or W. */
    const isUngraded = (course) => printedCode(course) !== null && letterFor(course) === printedCode(course);

    /** Credits that count in the CGPA: none without a grade, whatever the sheet prints. */
    const weight = (course) => (isUngraded(course) ? 0 : course.credits);

    /** Credits toward the degree. A P earns them without counting in the CGPA, and so does T, a transferred course. */
    const earnedCredits = (course) => ((isUngraded(course) ? /^[PT]$/.test(printedCode(course)) : course.gradePoints > 0) ? course.credits : 0);

    /** A W, I or the like has no credits on the sheet, so it needs some once it is given a grade. */
    function creditsOnceGraded(course) {
        return course.credits === 0 && printedCode(course) && printedCode(course) !== 'P' && !isUngraded(course)
            ? getStandardCredits(course.courseCode) : null;
    }

    const SEASONS = ['SPRING', 'SUMMER', 'FALL'];

    /** Semesters as consecutive numbers, or null for a name that is not a semester. */
    function semesterNumber(name) {
        const m = /^(SPRING|SUMMER|FALL)\s+(\d{4})$/i.exec(name || '');
        return m && Number(m[2]) * 3 + SEASONS.indexOf(m[1].toUpperCase());
    }

    /**
     * Courses worth retaking, by how much the CGPA gains if each ended at `points`.
     * Leaves out courses already changed on the sheet and ones only planned.
     * A passed course can be repeated once, within two semesters of taking it. Ones
     * past that come last, with the `limit` they are past. An F has no such limit.
     */
    function rankRetakes(courses, points) {
        const { credits } = summarize(courses);
        // The next chance is the semester after the last one on the sheet.
        const last = Math.max(...courses.filter(c => !c.isPlanned).map(c => semesterNumber(c.semesterName) ?? 0));
        return courses
            .filter(c => weight(c) > 0 && c.gradePoints < points && c.gradePoints === c.originalPoints && !c.isPlanned)
            .map(course => ({
                course,
                gain: course.credits * (points - course.gradePoints) / credits,
                limit: course.gradePoints === 0 ? null
                    : course.retakeType?.includes('RP') ? 'repeated'
                        : last - (semesterNumber(course.semesterName) ?? last) >= 2 ? 'late' : null
            }))
            .sort((a, b) => Boolean(a.limit) - Boolean(b.limit) || b.gain - a.gain);
    }

    /**
     * Average needed over `creditsLeft` for a CGPA printed as `target`, the lowest
     * letter that gives it, and the CGPA that straight A's would give. Credits left
     * are ones still to earn, so they include taking the failed courses again,
     * unless `newOnly` says they are all courses not on the sheet yet.
     */
    function planTarget(courses, target, creditsLeft, newOnly = false) {
        const { credits, failed, cgpa } = summarize(courses);
        const total = newOnly ? credits + creditsLeft : Math.max(credits, credits - failed + creditsLeft); // a passed retake replaces its F
        const exact = ((target - 0.005) * total - cgpa * credits) / creditsLeft; // half a hundredth rounds up
        const needed = Math.max(0, Math.ceil(Number((exact * 100).toFixed(6))) / 100);
        return {
            needed,
            letter: GRADE_SCALE.filter(g => g.points > 0 && g.points >= needed).pop()?.letter,
            best: roundGpa((cgpa * credits + 4 * creditsLeft) / total)
        };
    }

    /**
     * Retakes that lead to `target`, biggest gain first, each step on top of the ones
     * before it: the CGPA after it, and the average then needed over `creditsLeft`
     * (null without any). Uses only courses that may still be taken again, and stops
     * at the step that is enough.
     */
    function planRetakes(courses, target, creditsLeft, points) {
        const steps = [];
        let planned = courses;
        let left = creditsLeft;
        for (const { course, limit } of rankRetakes(courses, points)) {
            if (limit) break; // these come last
            planned = planned.map(c => (c === course ? { ...c, gradePoints: points } : c));
            const cgpa = roundGpa(summarize(planned).cgpa);
            if (course.gradePoints === 0) left = Math.max(0, left - course.credits); // earned by this retake
            const needed = !(creditsLeft > 0) ? null
                : left > 0 ? planTarget(planned, target, left).needed
                    : cgpa >= target ? 0 : Infinity;
            steps.push({ courseCode: course.courseCode, cgpa, needed });
            if (cgpa >= target && !needed) break;
        }
        return steps;
    }

    /** The next tenth above a CGPA, as a first target to aim for. */
    const suggestTarget = (cgpa) => Math.min(4, (Math.floor(roundGpa(cgpa) * 10 + 1e-6) + 1) / 10);

    /** The order with one more semester, placed by date. */
    function addSemester(order, name) {
        if (order.includes(name)) return order;
        const number = semesterNumber(name);
        const later = order.findIndex(other => number && semesterNumber(other) > number);
        return later < 0 ? [...order, name] : [...order.slice(0, later), name, ...order.slice(later)];
    }

    /**
     * Semesters a course can be added to, and the one after the `finished` courses.
     * Without any dated course: the last six years up to two years ahead.
     */
    function semesterChoices(order, finished, today = new Date()) {
        const last = Math.max(...finished.map(c => semesterNumber(c.semesterName) ?? -1), -1);
        const now = today.getFullYear() * 3 + Math.floor(today.getMonth() / 4);
        const [from, to] = last < 0 ? [now - 17, now + 6] : [last + 1, last + 6];
        const names = Array.from({ length: to - from + 1 }, (_, i) =>
            `${SEASONS[(from + i) % 3]} ${Math.floor((from + i) / 3)}`);
        return { names: names.reduce(addSemester, order), next: last < 0 ? '' : names[0] };
    }

    /** Group courses by semester, in the order the grade sheet lists them. */
    function groupCourses(courses, semesterOrder) {
        const groups = semesterOrder
            .map(name => ({ name, courses: courses.filter(c => c.semesterName === name) }))
            .filter(group => group.courses.length > 0);
        const rest = courses.filter(c => !semesterOrder.includes(c.semesterName));
        if (rest.length > 0) {
            groups.push({ name: groups.length > 0 ? 'ADDITIONAL COURSES' : 'COURSES', courses: rest });
        }
        return groups;
    }

    /** What differs between two lists of courses, one line each. */
    function describeChanges(original, courses) {
        const before = new Map(original.map(c => [c.courseCode, c]));
        const lines = [];
        for (const course of courses) {
            const old = before.get(course.courseCode);
            before.delete(course.courseCode);
            if (!old) lines.push(`${course.courseCode} added, ${letterFor(course)}`);
            else if (old.gradePoints !== course.gradePoints || letterFor(old) !== letterFor(course)) {
                const [from, to] = [letterFor(old), letterFor(course)];
                lines.push(from === to
                    ? `${course.courseCode} ${old.gradePoints.toFixed(2)} to ${course.gradePoints.toFixed(2)}`
                    : `${course.courseCode} ${from} to ${to}`);
            }
        }
        return [...lines, ...[...before.keys()].map(code => `${code} removed`)];
    }

    function summarize(courses) {
        const sum = (pick) => courses.reduce((total, course) => total + pick(course), 0);
        const credits = sum(weight);
        return {
            courses: courses.length,
            creditCourses: courses.filter(c => c.credits > 0).length,
            credits,
            earned: sum(earnedCredits),
            failed: sum(c => (c.gradePoints > 0 ? 0 : weight(c))),
            cgpa: credits > 0 ? sum(c => weight(c) * c.gradePoints) / credits : 0
        };
    }

    /** What the PDF prints: the student, and each semester with its courses and totals. */
    function buildGradeSheetData({ student, semesterOrder }, courses) {
        const soFar = [];
        const semesters = groupCourses(courses, semesterOrder).map(group => {
            soFar.push(...group.courses);
            const semester = summarize(group.courses);
            const cumulative = summarize(soFar);
            return {
                name: group.name,
                courses: group.courses.map(course => ({
                    code: course.courseCode,
                    title: course.title,
                    credits: earnedCredits(course), // a failed course earns nothing
                    grade: letterFor(course),
                    points: course.gradePoints
                })),
                summary: {
                    semAttempted: semester.credits, semEarned: semester.earned, gpa: roundGpa(semester.cgpa),
                    cumAttempted: cumulative.credits, cumEarned: cumulative.earned, cgpa: roundGpa(cumulative.cgpa)
                }
            };
        });
        return {
            student: student.id ? student : { id: '', name: 'Student', programType: '', program: '' },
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
        creditsOnceGraded,
        closestGrade,
        pointsToLetter,
        rankRetakes,
        planTarget,
        planRetakes,
        PROGRAMS,
        findProgram,
        standing,
        describeChanges,
        suggestTarget,
        addSemester,
        semesterChoices,
        GRADE_SCALE,
        groupCourses,
        summarize,
        buildGradeSheetData
    };
});
