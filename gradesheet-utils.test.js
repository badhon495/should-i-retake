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

test('reads spreadsheets with and without a header, and drops junk codes', () => {
    assert.strictEqual(utils.parseSheetRows([['CSE110', 3, 4], ['cse 111', '3', '3.00']]).courses.length, 2);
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
    assert.deepStrictEqual(utils.summarize([course]), { courses: 1, creditCourses: 1, credits: 3, earned: 0, cgpa: 0 });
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

test('spreadsheet codes may carry notes, and unusable rows are counted', () => {
    const { courses, skipped } = utils.parseSheetRows([...Array(8).fill(['My grades']), ['Course Code', 'Credits', 'Grade Points'],
        ['CSE110 (RP)', 3, 2], ['cse-111', 3, 3], ['CSE230 RT', 3, 4], ['CSE99999', 3, 4], ['CSE220', 3, ''], ['Total', 9, 3]]);
    assert.deepStrictEqual(courses.map(c => [c.courseCode, c.retakeType]), [['CSE110', 'RP'], ['CSE111', null], ['CSE230', 'RT']]);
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
        const end = (average) => utils.roundGpa((9 * points / 100 + average * left) / (9 + left));
        if (needed <= 4) assert.ok(end(needed) >= goal / 100);
        if (needed > 0) assert.ok(end(needed - 0.011) < goal / 100);
        checked++;
    }
    assert.ok(checked > 5000);
});
