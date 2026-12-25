// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const utils = require('./gradesheet-utils.js');

const byCode = (courses, code) => courses.find(c => c.courseCode === code);

const SHEET = `BRAC University
UNDERGRADUATE
Student ID : 22101999
Name : SAMPLE STUDENT PROGRAM: BACHELOR OF SCIENCE IN
COMPUTER SCIENCE
Course No Course Title Credits Earned Grade Grade Points
SEMESTER: SPRING 2022
CSE110 WEB Page DESIGN 3.00 B+ 3.30
MAT110 CALCULUS 0.00 F 0.00
PHY111 PHYSICS I 3.00 B+ (RP) 3.30
ENG091 FOUNDATION COURSE 0.00 P 0.00
SEMESTER Credits Attempted 9.00 Credits Earned 6.00 GPA 2.20
SEMESTER: SUMMER 2022
MAT110 CALCULUS 3.00 B- (RT) 2.70
PHY111 PHYSICS I 3.00 C (RP) 2.00
MAT120 INTEGRAL CALCULUS 0.00 F 0.00
CSE230 DISCRETE MATHEMATICS 0.00 W 0.00
SEMESTER: FALL 2022
CSE230 DISCRETE MATHEMATICS 3.00 A- 3.70
INTEGRATED DESIGN
CSE400 4.00 A 4.00
PROJECT`;

test('rounds a CGPA to two decimals without floating point slips', () => {
    assert.strictEqual(utils.roundGpa(2.3), 2.3);
    assert.strictEqual(utils.roundGpa(3.015), 3.02);
    assert.strictEqual(utils.roundGpa(1.005), 1.01);
    assert.strictEqual(utils.roundGpa(3.684999), 3.68);
    for (let i = 0; i <= 400; i++) assert.strictEqual(utils.roundGpa(i / 100), i / 100);
});

test('reads a grade sheet and keeps the right attempt with its own semester', () => {
    const { gradeSheetInfo, courses } = utils.parseGradeSheet(SHEET);
    assert.deepStrictEqual(gradeSheetInfo.student, {
        id: '22101999', name: 'SAMPLE STUDENT', programType: 'UNDERGRADUATE',
        program: 'BACHELOR OF SCIENCE IN COMPUTER SCIENCE'
    });
    assert.strictEqual(courses.length, 7);
    assert.strictEqual(byCode(courses, 'CSE110').title, 'WEB Page DESIGN');
    assert.strictEqual(byCode(courses, 'MAT110').gradePoints, 2.7);
    // a repeat counts the latest grade, even a lower one, and its own semester
    assert.strictEqual(byCode(courses, 'PHY111').gradePoints, 2);
    assert.strictEqual(byCode(courses, 'PHY111').semesterName, 'SUMMER 2022');
    assert.strictEqual(byCode(courses, 'MAT120').credits, 3); // F counts
    assert.strictEqual(byCode(courses, 'ENG091').credits, 0); // prep does not
    assert.strictEqual(byCode(courses, 'CSE230').gradePoints, 3.7); // replaces the withdrawal
    assert.strictEqual(byCode(courses, 'CSE400').title, 'INTEGRATED DESIGN PROJECT');
});

test('finds every course when each cell is on its own line', () => {
    const text = 'CSE110\nPROGRAMMING\n3.00\nA\n4.00\nCSE111\nMORE\n3.00\nB\n3.00\nSEMESTER\nCredits Attempted\n6.00\nGPA\n3.50';
    const { courses } = utils.parseGradeSheet(text);
    assert.deepStrictEqual(courses.map(c => [c.courseCode, c.gradePoints]), [['CSE110', 4], ['CSE111', 3]]);
});

test('reads its own Excel file, also from the older version, and drops junk codes', () => {
    const { courses, gradeSheetInfo } = utils.parseSheetRows([
        ['Course Code', 'Credits Earned', 'Grade Points', 'Grade', 'Course Title', 'Semester', 'Type'],
        ['CSE110', 3, 3.3, 'B+', 'PROGRAMMING', 'SPRING 2022', 'Retake (RP)'],
        ['<img src=x>', 3, 4],
        [],
        ['SUMMARY'],
        ['Current CGPA', 3.3, 3.3]
    ]);
    assert.strictEqual(courses.length, 1);
    assert.strictEqual(courses[0].retakeType, 'RP');
    assert.deepStrictEqual(gradeSheetInfo.semesterOrder, ['SPRING 2022']);
    assert.strictEqual(utils.parseSheetRows([]).courses.length, 0);
});

test('a failed course counts as attempted, and as earned once its grade is raised', () => {
    const course = utils.createCourse({ courseCode: 'MAT120', grade: 'F', credits: 0, gradePoints: 0 });
    assert.deepStrictEqual(utils.summarize([course]), { courses: 1, creditCourses: 1, credits: 3, earned: 0, failed: 3, cgpa: 0 });
    course.gradePoints = 4;
    assert.strictEqual(utils.summarize([course]).earned, 3);
    assert.strictEqual(utils.letterFor(course), 'A');
});

test('exported semester totals keep an F in the GPA but not in earned credits', () => {
    const { gradeSheetInfo, courses } = utils.parseGradeSheet(SHEET);
    const { semesters } = utils.buildGradeSheetData(gradeSheetInfo, courses);
    const summer = semesters.find(s => s.name === 'SUMMER 2022');
    assert.deepStrictEqual(
        [summer.summary.semAttempted, summer.summary.semEarned, summer.summary.gpa], [9, 6, 1.57]);
    assert.strictEqual(semesters[0].courses.find(c => c.code === 'ENG091').grade, 'P');
    assert.strictEqual(semesters.at(-1).summary.cgpa, utils.roundGpa(utils.summarize(courses).cgpa));
});

test('counts the best grade after an F and the latest grade of a repeat', () => {
    const counted = (...rows) => utils.parseGradeSheet(
        ['SEMESTER: X', ...rows.map(row => `CSE110 TITLE ${row}`)].join('\n')).courses[0].gradePoints;
    assert.strictEqual(counted('0.00 F 0.00', '3.00 B (RT) 3.00', '3.00 C (RT) 2.00'), 3);
    assert.strictEqual(counted('0.00 F 0.00', '3.00 C 2.00'), 2);
    assert.strictEqual(counted('3.00 C 2.00', '3.00 D (RP) 1.00'), 1);
    assert.strictEqual(counted('3.00 C 2.00', '3.00 B 3.00'), 3);
    assert.strictEqual(counted('3.00 C 2.00', '0.00 W 0.00'), 2);
});

test('only an F is given assumed credits', () => {
    const credits = (grade) => utils.createCourse({ courseCode: 'HUM103', grade, credits: 0, gradePoints: 0 }).credits;
    assert.deepStrictEqual(['F', 'F (RT)', '', 'W', 'I', 'P'].map(credits), [3, 3, 3, 0, 0, 0]);
});

test('ranks retakes by gain, and the gain matches what the sheet then shows', () => {
    const make = (courseCode, credits, gradePoints) => utils.createCourse({ courseCode, credits, gradePoints });
    const courses = [make('AAA100', 3, 2), make('BBB100', 4, 2), make('CCC100', 3, 0), make('DDD100', 3, 4), make('EEE100', 0, 1)];
    const ranked = utils.rankRetakes(courses, 3.3);
    assert.deepStrictEqual(ranked.map(r => r.course.courseCode), ['CCC100', 'BBB100', 'AAA100']);
    const before = utils.summarize(courses).cgpa;
    ranked[0].course.gradePoints = 3.3;
    assert.ok(Math.abs(utils.summarize(courses).cgpa - before - ranked[0].gain) < 1e-9);
    assert.strictEqual(utils.rankRetakes(courses, 3.3).length, 2); // the changed one leaves the list
});

test('works out the average needed for a target', () => {
    const courses = [utils.createCourse({ courseCode: 'AAA100', credits: 3, gradePoints: 3 })];
    assert.deepStrictEqual(utils.planTarget(courses, 3.5, 3), { needed: 3.99, letter: 'A', best: 3.5 });
    assert.strictEqual(utils.planTarget(courses, 3.6, 3).needed > 4, true);
    assert.strictEqual(utils.planTarget(courses, 1, 3).needed, 0);
    assert.strictEqual(utils.planTarget(courses, 3.1, 9).needed, 3.13); // 3.1267 rounded up
});

test('the average needed this semester is enough, with the new courses on the sheet', () => {
    const make = (courseCode, credits, gradePoints) => utils.createCourse({ courseCode, credits, gradePoints });
    const courses = [make('AAA100', 3, 3), make('BBB100', 3, 0), make('CCC100', 3, 3.7)]; // the F stays on the sheet
    for (const credits of [1, 3, 12, 15]) for (let goal = 200; goal <= 400; goal++) {
        const { needed, best } = utils.planTarget(courses, goal / 100, credits, true);
        const end = (average) => utils.roundGpa(utils.summarize([...courses, { credits, gradePoints: average }]).cgpa);
        assert.strictEqual(best, end(4));
        assert.strictEqual(needed <= 4, best >= goal / 100, `${credits} ${goal}`);
        if (needed <= 4) assert.ok(end(needed) >= goal / 100);
        if (needed > 0) assert.ok(end(needed - 0.011) < goal / 100);
    }
});

test('shows the letter of the points, not a stale one from an edited spreadsheet', () => {
    const letter = (grade, credits, gradePoints) =>
        utils.letterFor(utils.createCourse({ courseCode: 'CSE110', grade, credits, gradePoints }));
    assert.deepStrictEqual([letter('F', 3, 4), letter('W', 0, 0), letter('P', 0, 0), letter('', 0, 0)], ['A', 'W', 'P', 'F']);
});

// Same line layout as a real BRACU sheet read by pdf.js: runs of spaces, titles
// wrapped around their row, a page break inside a semester. Grades are invented.
const REAL_LAYOUT = `SEMESTER:   SPRING 2024
CSE421   COMPUTER NETWORKS   3.00   A+   4.00
ENG091   FOUNDATION COURSE (IN ENGLISH)   0.00   A-   3.70
MATHEMATICS I: DIFFERENTIAL CALCULUS & COORDINATE
MAT110   3.00   B   3.00
GEOMETRY
CSE400   PROJECT & THESIS   0.00   F (NT)   0.00
BRAC University
Page 2 of 2
Name   :   SAMPLE STUDENT PROGRAM: BACHELOR OF SCIENCE IN COMPUTER
SCIENCE
Course No   Course Title   Credits Earned   Grade   Grade Points
SEMESTER   Credits Attempted   10.00   Credits Earned   6.00   GPA   2.10
CUMULATIVE   Credits Attempted   10.00   Credits Earned   6.00   CGPA   2.10`;

test('takes the credits of an F from the semester total', () => {
    const { gradeSheetInfo, courses } = utils.parseGradeSheet(REAL_LAYOUT);
    const thesis = byCode(courses, 'CSE400');
    assert.deepStrictEqual([thesis.credits, thesis.assumedCredits], [4, false]);
    assert.strictEqual(utils.letterFor(thesis), 'F');
    assert.strictEqual(byCode(courses, 'MAT110').title, 'MATHEMATICS I: DIFFERENTIAL CALCULUS & COORDINATE GEOMETRY');
    assert.strictEqual(gradeSheetInfo.printedCGPA, 2.1);
    assert.strictEqual(utils.roundGpa(utils.summarize(courses).cgpa), 2.1);
});

test('keeps guessing when a semester has two F courses', () => {
    const { courses } = utils.parseGradeSheet(`SEMESTER: X
CSE110 ONE 0.00 F 0.00
CSE111 TWO 0.00 F 0.00
SEMESTER Credits Attempted 7.00 Credits Earned 0.00 GPA 0.00`);
    assert.deepStrictEqual(courses.map(c => [c.credits, c.assumedCredits]), [[3, true], [3, true]]);
});

test('keeps a printed A+ until the grade changes', () => {
    const course = byCode(utils.parseGradeSheet(REAL_LAYOUT).courses, 'CSE421');
    assert.strictEqual(utils.letterFor(course), 'A+');
    assert.strictEqual(utils.letterFor(course, 3.7), 'A-');
});

const read = (...rows) => utils.parseGradeSheet(['SEMESTER: X', ...rows].join('\n')).courses;

test('numbers inside a title are not credits', () => {
    const [course] = read('CSE392 WEB 2.0 SYSTEMS 3.00 A 4.00');
    assert.deepStrictEqual([course.title, course.credits], ['WEB 2.0 SYSTEMS', 3]);
    assert.strictEqual(read('HISTORY OF THE 20TH CENTURY AND', 'HIS201 3.00 A 4.00', 'THE 21ST CENTURY')[0].title,
        'HISTORY OF THE 20TH CENTURY AND THE 21ST CENTURY');
    assert.strictEqual(read('CSE490 RT SYSTEMS 3.00 B 3.00')[0].retakeType, null);
});

test('a pass always replaces an F, marked or not', () => {
    assert.strictEqual(read('CSE110 A 0.00 F 0.00', 'CSE110 A 0.00 F (RT) 0.00', 'CSE110 A 3.00 B 3.00')[0].gradePoints, 3);
});

test('does not trust a semester total that disagrees with its courses', () => {
    const courses = read('CSE400 THESIS 0.00 F 0.00', 'CSE110 ONE 3.00 C 2.00', 'CSE111 TWO 3.00 B 3.00',
        'SEMESTER Credits Attempted 7.00 Credits Earned 3.00 GPA 1.00');
    assert.deepStrictEqual([courses[0].credits, courses[0].assumedCredits], [3, true]);
});

test('rows of an edited file that cannot be used are counted', () => {
    const { courses, skipped } = utils.parseSheetRows([['Course Code', 'Credits', 'Grade Points'],
        ['cse-111', 3, 3], ['CSE99999', 3, 4], ['CSE220', 3, ''], ['Total Courses', 9]]);
    assert.deepStrictEqual(courses.map(c => c.courseCode), ['CSE111']);
    assert.strictEqual(skipped, 2);
});

test('an exported file keeps zero credits and drops stale letters', () => {
    const { courses } = utils.parseSheetRows([['Course Code', 'Credits', 'Grade Points', 'Grade', 'Type'],
        ['HUM103', 0, 0, 'F', 'From Grade Sheet'], ['CSE110', 3, 0, 'A', 'From Grade Sheet']]);
    assert.strictEqual(courses[0].credits, 0);
    assert.strictEqual(utils.letterFor(courses[1]), 'F');
});

test('the target planner agrees with itself and with rounding', () => {
    let checked = 0;
    for (let points = 0; points <= 400; points += 7) for (const left of [1, 3, 35, 90]) for (let goal = 5; goal <= 400; goal += 13) {
        const courses = [utils.createCourse({ courseCode: 'AAA100', credits: 9, gradePoints: points / 100 })];
        const { needed, letter, best } = utils.planTarget(courses, goal / 100, left);
        assert.strictEqual(needed <= 4, best >= goal / 100, `${points} ${left} ${goal}`);
        assert.strictEqual(Boolean(letter), needed <= 4);
        const end = (average) => utils.roundGpa((9 * points / 100 + average * left) / (points ? 9 + left : Math.max(9, left)));
        if (needed <= 4) assert.ok(end(needed) >= goal / 100);
        if (needed > 0) assert.ok(end(needed - 0.011) < goal / 100);
        checked++;
    }
    assert.ok(checked > 5000);
});

test('retake steps add up and stop when the target is reached', () => {
    const courses = [['AAA100', 0], ['BBB100', 2], ['CCC100', 3], ['DDD100', 4]]
        .map(([courseCode, gradePoints]) => utils.createCourse({ courseCode, credits: 3, gradePoints }));
    assert.deepStrictEqual(utils.planRetakes(courses, 3, 0, 3.3), [{ courseCode: 'AAA100', cgpa: 3.08, needed: null }]);
    assert.deepStrictEqual(utils.planRetakes(courses, 3.9, 0, 3.3).map(s => s.cgpa), [3.08, 3.4, 3.48]);
    const steps = utils.planRetakes(courses, 3.5, 12, 3.3);
    assert.deepStrictEqual(steps.map(s => s.needed), [4.06, 3.63, 3.53]);
    const after = courses.map((c, i) => (i === 0 ? { ...c, gradePoints: 3.3 } : c));
    assert.strictEqual(steps[0].needed, utils.planTarget(after, 3.5, 9).needed);
});

test('suggests a target just above the CGPA', () => {
    assert.deepStrictEqual([0, 2.62, 3.7, 3.74, 3.95, 4].map(utils.suggestTarget), [0.1, 2.7, 3.8, 3.8, 4, 4]);
    for (let i = 0; i < 400; i++) assert.ok(utils.suggestTarget(i / 100) > i / 100, i);
});

test('semesters are offered and placed by date', () => {
    const order = ['TRANSFER', 'FALL 2023', 'SPRING 2024'];
    const { names, next } = utils.semesterChoices(order, [{ semesterName: 'SPRING 2024' }, { semesterName: null }]);
    assert.strictEqual(next, 'SUMMER 2024');
    assert.deepStrictEqual(names.slice(0, 6), [...order, 'SUMMER 2024', 'FALL 2024', 'SPRING 2025']);
    assert.deepStrictEqual(utils.addSemester(['FALL 2023', 'FALL 2024'], 'SPRING 2024'), ['FALL 2023', 'SPRING 2024', 'FALL 2024']);
    const typed = utils.semesterChoices(['FALL 2022'], [], new Date(2026, 11, 25));
    assert.strictEqual(typed.next, '');
    assert.deepStrictEqual([typed.names[0], typed.names.at(-1), typed.names.length], ['SPRING 2021', 'FALL 2028', 24]);
});

test('follows the BRACU scale: D- is 0.70 and A+ can be chosen', () => {
    assert.strictEqual(read('CSE110 A 3.00 D- 0.70')[0].gradePoints, 0.7);
    assert.deepStrictEqual([0.7, 1, 0, 4].map(utils.pointsToLetter), ['D-', 'D', 'F', 'A']);
    const course = utils.createCourse({ courseCode: 'CSE110', credits: 3, gradePoints: 3 });
    assert.strictEqual(utils.letterFor({ ...course, gradePoints: 4, pickedLetter: 'A+' }), 'A+');
    assert.strictEqual(utils.letterFor({ ...course, gradePoints: 3.7, pickedLetter: 'A+' }), 'A-');
});

test('repeats past the limit come last and stay out of the plan', () => {
    const make = (courseCode, gradePoints, semesterName, retakeText) =>
        utils.createCourse({ courseCode, credits: 3, gradePoints, semesterName, retakeText });
    const courses = [
        make('OLD100', 1, 'FALL 2023'), make('OLD200', 0, 'FALL 2023'), make('NEW100', 2, 'SPRING 2024'),
        make('NEW200', 1, 'SUMMER 2024', 'RP'), make('NEW300', 2.3, 'SUMMER 2024'), make('ANY100', 2.7, null)
    ];
    assert.deepStrictEqual(utils.rankRetakes(courses, 3).map(r => [r.course.courseCode, r.limit]), [
        ['OLD200', null], ['NEW100', null], ['NEW300', null], ['ANY100', null], ['OLD100', 'late'], ['NEW200', 'repeated']
    ]);
    assert.deepStrictEqual(utils.planRetakes(courses, 4, 0, 3).map(s => s.courseCode), ['OLD200', 'NEW100', 'NEW300', 'ANY100']);
});

test('finds the program named on a sheet, and never guesses', () => {
    const credits = (text) => utils.findProgram(text)?.credits;
    assert.strictEqual(credits('BACHELOR OF SCIENCE IN COMPUTER SCIENCE'), 124);
    assert.strictEqual(credits('Bachelor of Science in Computer Science & Engineering'), 136);
    assert.strictEqual(credits('BACHELOR OF BUSINESS ADMINISTRATION'), 130);
    assert.strictEqual(credits('MASTER OF BUSINESS ADMINISTRATION'), 60);
    assert.strictEqual(credits('EXECUTIVE MASTER OF BUSINESS ADMINISTRATION'), 45);
    assert.strictEqual(credits('BACHELOR OF LAWS (HONS.)'), 135);
    assert.strictEqual(credits('BACHELOR OF SOCIAL SCIENCES IN ECONOMICS'), 120);
    for (const text of ['BACHELOR OF SCIENCE IN COMPUTER', 'BACHELOR OF SCIENCE IN APPLIED PHYSICS AND', 'PHYSICS', '', undefined]) {
        assert.strictEqual(utils.findProgram(text), null, text);
    }
    assert.strictEqual(new Set(utils.PROGRAMS.map(p => p.name)).size, utils.PROGRAMS.length);
});

test('credits left include a failed course only once', () => {
    const make = (courseCode, gradePoints) => utils.createCourse({ courseCode, credits: 3, gradePoints });
    // 3 of 6 credits earned, 3 left: an A in the retake gives (3 + 4) / 2.
    assert.strictEqual(utils.planTarget([make('AAA100', 3), make('BBB100', 0)], 3.5, 3).best, 3.5);
    const [step] = utils.planRetakes([make('AAA100', 3), make('BBB100', 0)], 3.9, 3, 4);
    assert.deepStrictEqual([step.cgpa, step.needed], [3.5, Infinity]);
});

test('honours and probation lines', () => {
    assert.strictEqual(utils.standing(1.9), 'Below 2.00, which means probation. 0.10 to go.');
    assert.strictEqual(utils.standing(2), '1.50 below Distinction (3.50).');
    assert.strictEqual(utils.standing(3.495), 'Distinction, and 0.15 below High Distinction (3.65).');
    assert.strictEqual(utils.standing(3.74), 'High Distinction, and 0.06 below Highest Distinction (3.80).');
    assert.strictEqual(utils.standing(3.8), 'Highest Distinction, the top level.');
});

test('describes what a plan changes', () => {
    const make = (courseCode, gradePoints) => utils.createCourse({ courseCode, credits: 3, gradePoints });
    const original = [make('AAA100', 0), make('BBB100', 3), make('CCC100', 3.3)];
    const plan = [{ ...original[0], gradePoints: 3.3 }, { ...original[2], gradePoints: 3.4 }, make('DDD100', 4)];
    assert.deepStrictEqual(utils.describeChanges(original, plan),
        ['AAA100 F to B+', 'CCC100 3.30 to 3.40', 'DDD100 added, A', 'BBB100 removed']);
    assert.deepStrictEqual(utils.describeChanges(original, original), []);
});

test('P, W and I stay out of the CGPA, even with credits printed', () => {
    const rows = [['Course Code', 'Credits', 'Grade Points', 'Grade'], ['CSE110', 3, 4, 'A'], ['CSE111', 3, 0, 'F']];
    for (const [grade, earned] of [['W', 3], ['I', 3], ['P', 6]]) {
        const { courses } = utils.parseSheetRows([...rows, ['CSE220', 3, 0, grade]]);
        const { cgpa, credits, earned: got, failed } = utils.summarize(courses);
        assert.deepStrictEqual([cgpa, credits, got, failed], [2, 6, earned, 3], grade);
        assert.deepStrictEqual(utils.rankRetakes(courses, 3.3).map(r => r.course.courseCode), ['CSE111']);
        assert.strictEqual(utils.planTarget(courses, 3, 12).best, 4); // the F is replaced: 3 + 12 credits of A
        const { summary } = utils.buildGradeSheetData({ student: {}, semesterOrder: [] }, courses).semesters[0];
        assert.deepStrictEqual([summary.semAttempted, summary.semEarned, summary.gpa], [6, earned, 2]);
    }
    const again = utils.parseSheetRows([rows[0], ['CSE110', 3, 3, 'B'], ['CSE110', 3, 0, 'W']]);
    assert.strictEqual(again.courses[0].grade, 'B'); // withdrawing from a repeat keeps the pass
});

test('a W can be given a grade, an F too, and gets credits then', () => {
    const course = utils.createCourse({ courseCode: 'CSE110', credits: 0, gradePoints: 0, grade: 'W' });
    assert.strictEqual(utils.creditsOnceGraded(course), null);
    assert.strictEqual(utils.creditsOnceGraded({ ...course, gradePoints: 4 }), 3);
    const failed = { ...course, pickedLetter: 'F' };
    assert.deepStrictEqual([utils.letterFor(failed), utils.creditsOnceGraded(failed)], ['F', 3]);
    assert.deepStrictEqual(utils.describeChanges([course], [failed]), ['CSE110 W to F']);
});

test('semesters stay in order when the rows of the file were sorted', () => {
    const { gradeSheetInfo } = utils.parseSheetRows([['Course Code', 'Credits', 'Grade Points', 'Semester'],
        ['CSE110', 3, 3.7, 'Fall 2024'], ['CSE111', 3, 3, 'SPRING  2024'], ['CSE220', 3, 2, 'Summer 2024'], ['CSE221', 3, 2, '']]);
    assert.deepStrictEqual(gradeSheetInfo.semesterOrder, ['SPRING 2024', 'SUMMER 2024', 'FALL 2024']);
});

test('points between two grades go to the closest, the lower one in the middle', () => {
    const cases = [[3.27, 3.3], [3.14, 3], [3.15, 3], [3.16, 3.3], [3.85, 3.7], [3.86, 4], [2.5, 2.3], [0.35, 0], [0.36, 0.7], [0, 0], [4, 4]];
    for (const [typed, points] of cases) assert.strictEqual(utils.closestGrade(typed).points, points, String(typed));
    for (const { points } of utils.GRADE_SCALE) assert.strictEqual(utils.closestGrade(points).points, points);
});

test('an edited file can use lowercase grades and decimal commas', () => {
    const { courses } = utils.parseSheetRows([
        ['Course Code', 'Credits', 'Grade Points', 'Grade'],
        ['CSE110', '3,00', '3,70', 'a-'],
        ['CSE111', 3, 0, 'w']
    ]);
    assert.strictEqual(utils.summarize(courses).cgpa.toFixed(2), '3.70');
    assert.strictEqual(utils.letterFor(courses[1]), 'W');
});

test('the latest repeat counts, unless the sheet marks it NT', () => {
    const counted = (first, second) => utils.parseGradeSheet(
        `SEMESTER: FALL 2023\nCSE250 CIRCUITS ${first}\nSEMESTER: SPRING 2024\nCSE250 CIRCUITS ${second}`).courses[0].gradePoints;
    assert.strictEqual(counted('3.00 B 3.00', '3.00 C 2.00'), 2);
    assert.strictEqual(counted('3.00 B 3.00', '0.00 F 0.00'), 0);
    assert.strictEqual(counted('3.00 B (NT) 3.00', '0.00 F (RP) 0.00'), 0);
    assert.strictEqual(counted('3.00 B 3.00', '3.00 C (NT) 2.00'), 3); // the older rule: the best one
    assert.strictEqual(counted('3.00 D- 0.70', '0.00 F (NT) 0.00'), 0.7);
});

test('a kept attempt is listed where it was taken', () => {
    const { courses } = utils.parseGradeSheet('SEMESTER: FALL 2023\nCSE250 CIRCUITS 3.00 D 1.00\nPHY111 PHYSICS I 3.00 B 3.00\n' +
        'SEMESTER: SPRING 2024\nENG102 COMPOSITION 3.00 A 4.00\nCSE250 CIRCUITS 3.00 C (RP) 2.00');
    assert.deepStrictEqual(courses.map(course => course.courseCode), ['PHY111', 'ENG102', 'CSE250']);
});

test('a P printed with points stays a P until a grade is picked', () => {
    const course = utils.createCourse({ courseCode: 'MAT092', grade: 'P', credits: 3, gradePoints: 2.7 });
    assert.strictEqual(utils.letterFor(course), 'P');
    assert.deepStrictEqual([utils.summarize([course]).credits, utils.summarize([course]).earned], [0, 3]);
    assert.strictEqual(utils.letterFor({ ...course, pickedLetter: 'B-' }), 'B-');
    assert.strictEqual(utils.letterFor({ ...course, gradePoints: 3 }), 'B');
});

test('a code that is not a grade is shown as printed and never counts as an F', () => {
    for (const [code, earned] of [['P', 3], ['T', 3], ['W', 0], ['I', 0], ['AU', 0], ['R', 0], ['XY', 0]]) {
        for (const mark of ['', ' (NT)', ' (RT)']) {
            const { courses } = utils.parseGradeSheet(`SEMESTER: FALL 2023\nCSE110 PROGRAMMING 3.00 ${code}${mark} 0.00\nPHY111 PHYSICS I 3.00 B 3.00`);
            const { cgpa, earned: total } = utils.summarize(courses);
            assert.deepStrictEqual([utils.letterFor(courses[0]), cgpa, total], [code, 3, 3 + earned], code + mark);
        }
    }
    for (const grade of ['A+', 'A', 'A-', 'B+', 'D-', 'F']) { // marks do not hide a real grade
        const points = utils.GRADE_SCALE.find(({ letter }) => letter === grade)?.points ?? 4;
        assert.strictEqual(utils.letterFor(utils.createCourse({ courseCode: 'CSE110', grade: `${grade} (RP)`, credits: 3, gradePoints: points })), grade);
    }
});
