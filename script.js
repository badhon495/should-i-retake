const PDFJS_BUILD = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build'; // legacy: runs on older phones
const PDFJS = [`${PDFJS_BUILD}/pdf.min.mjs`, 'sha384-8Nzt4NtLKsO5Ksqwrdc+JzLh0297H8590bi0lcBPKcMRxReio/DNZsRsiBMZydqe'];
const PDFJS_WORKER = `${PDFJS_BUILD}/pdf.worker.min.mjs`;
// SheetJS publishes fixed versions only on its own CDN; cdnjs stops at 0.18.5.
const SHEETJS = ['https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js', 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT'];

const $ = (id) => document.getElementById(id);

/** An error whose message is written for the person using the page. */
class UserError extends Error {}

/** Text of one PDF page, one line per row of the sheet. */
async function extractPageText(pdf, pageNumber) {
    const page = await pdf.getPage(pageNumber);
    const { items } = await page.getTextContent();
    const lines = new Map();
    for (const item of items) {
        const y = Math.round(item.transform[5]);
        if (!lines.has(y)) lines.set(y, []);
        lines.get(y).push({ text: item.str, x: item.transform[4] });
    }
    return [...lines.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([, row]) => row.sort((a, b) => a.x - b.x).map(item => item.text).join(' ').trim())
        .filter(Boolean)
        .join('\n');
}

async function readPDF(file) {
    await GradeSheetPDF.loadScript(...PDFJS);
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    const task = pdfjsLib.getDocument({ data: await file.arrayBuffer() });
    try {
        const pdf = await task.promise;
        const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => extractPageText(pdf, i + 1)));
        return GradeSheetUtils.parseGradeSheet(pages.join('\n'));
    } finally {
        task.destroy();
    }
}

async function readExcel(file) {
    await GradeSheetPDF.loadScript(...SHEETJS);
    const workbook = XLSX.read(await file.arrayBuffer());
    const results = workbook.SheetNames.map(name =>
        GradeSheetUtils.parseSheetRows(XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1 })));
    return results.find(result => result.courses.length > 0) || results[0];
}

class GradeSheetAnalyzer {
    constructor() {
        this.courses = [];
        this.originalCourses = [];
        this.gradeSheetInfo = null;
        this.typed = false; // courses typed in by hand instead of read from a file
        this.unsaved = false;
        this.removed = null; // the last removed course, for Undo
        this.busy = false;
        this.messageTimer = null;
        this.initializeEventListeners();
    }

    initializeEventListeners() {
        const fileInput = $('fileInput');
        const pickFile = () => {
            GradeSheetPDF.loadScript(...PDFJS).catch(() => {}); // head start while the file dialog is open
            fileInput.click();
        };
        $('chooseBtn').addEventListener('click', pickFile);
        $('replaceBtn').addEventListener('click', pickFile);
        $('typeBtn').addEventListener('click', () => this.startTyping());
        fileInput.addEventListener('change', () => {
            const [file] = fileInput.files;
            if (file) this.openFile(file);
            fileInput.value = ''; // so picking the same file again still fires
        });

        // The whole page accepts a drop; otherwise a near miss makes the browser leave the page.
        const hasFile = (e) => e.dataTransfer.types.includes('Files'); // text can still be dragged into fields
        document.addEventListener('dragover', (e) => {
            if (!hasFile(e)) return;
            e.preventDefault();
            document.body.classList.add('dragging');
        });
        document.addEventListener('dragleave', (e) => {
            if (!e.relatedTarget) document.body.classList.remove('dragging');
        });
        document.addEventListener('drop', (e) => {
            if (!hasFile(e)) return;
            e.preventDefault();
            document.body.classList.remove('dragging');
            const [file] = e.dataTransfer.files;
            if (file) this.openFile(file);
        });

        const table = $('courseTable');
        table.addEventListener('input', (e) => {
            if (e.target.matches('.points-input')) this.updateGradePoints(e.target);
            else this.updateCredits(e.target);
        });
        table.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && e.target.matches('input')) e.target.blur();
        });
        table.addEventListener('click', (e) => {
            if (e.target.closest('.remove-btn')) this.deleteCourse(e.target.closest('tr').dataset.code);
        });

        const form = $('addCourseForm');
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.addCourse(form);
        });
        form.elements.code.addEventListener('input', (e) => e.target.setCustomValidity(''));

        $('retakeGrade').addEventListener('change', () => this.updatePlan());
        $('retakeList').addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (button) this.tryRetake(button.dataset.code);
        });
        $('targetForm').addEventListener('input', () => this.updatePlan());
        $('targetForm').addEventListener('submit', (e) => e.preventDefault());

        $('undoBtn').addEventListener('click', () => this.undoRemove());
        window.addEventListener('beforeunload', (e) => {
            if (!this.unsaved) return; // typed courses exist nowhere else
            e.preventDefault();
            e.returnValue = true; // Chrome before 119
        });

        $('resetBtn').addEventListener('click', () => this.resetToOriginal());
        $('exportExcelBtn').addEventListener('click', () => this.run('Preparing Excel file…', () => this.exportToExcel()));
        $('exportPdfBtn').addEventListener('click', () => this.run('Preparing PDF…', () => this.exportToPDF()));
    }

    /** Run one slow job at a time, showing progress and reporting how it ended. */
    async run(progress, job) {
        if (this.busy) return;
        this.busy = true;
        document.body.setAttribute('aria-busy', 'true');
        this.showMessage(progress, { sticky: true });
        try {
            this.showMessage(await job());
        } catch (error) {
            console.error(error);
            this.showMessage(
                error instanceof UserError ? error.message : 'That did not work. Check your internet connection and try again.',
                { error: true }
            );
        } finally {
            this.busy = false;
            document.body.removeAttribute('aria-busy');
        }
    }

    openFile(file) {
        const isPDF = /\.pdf$/i.test(file.name);
        if (!isPDF && !/\.xlsx?$/i.test(file.name)) {
            this.showMessage('Choose a PDF or Excel file (.pdf, .xlsx, .xls).', { error: true });
            return;
        }
        if (this.unsaved && !confirm('Opening a file replaces the courses you typed in. Continue?')) return;
        this.run('Reading your grade sheet…', async () => {
            let result;
            try {
                result = await (isPDF ? readPDF(file) : readExcel(file));
            } catch (error) {
                if (/^Failed to load|fake worker/.test(error.message)) throw error; // library download, not the file
                console.error(error);
                throw new UserError(`${file.name} could not be opened. It may be damaged or password protected.`);
            }
            if (result.courses.length === 0) {
                throw new UserError(isPDF
                    ? 'No courses found in this PDF. Use the grade sheet downloaded from BRACU, not a scan or photo.'
                    : 'No courses found in this file. It needs Course Code, Credits and Grade Points columns.');
            }
            // Assigned only on success, so a bad file never wipes the sheet already open.
            this.typed = false;
            this.gradeSheetInfo = result.gradeSheetInfo;
            this.originalCourses = result.courses;
            this.courses = result.courses.map(course => ({ ...course }));
            this.displayResults();
            window.scrollTo(0, 0);
            $('sheetTitle').focus({ preventScroll: true });
            const { skipped } = result;
            return `Read ${this.courses.length} ${this.courses.length === 1 ? 'course' : 'courses'} from ${file.name}.` +
                (skipped ? ` Skipped ${skipped} ${skipped === 1 ? 'row' : 'rows'} with a missing or invalid code, credits or grade points.` : '');
        });
    }

    startTyping() {
        if (this.busy) return; // a file is loading and would replace what is typed
        this.typed = true;
        this.gradeSheetInfo = { student: {}, semesterOrder: [] };
        this.originalCourses = [];
        this.courses = [];
        this.displayResults();
        $('addCourseForm').elements.code.focus();
    }

    updateSummary() {
        const { summarize, roundGpa } = GradeSheetUtils;
        const now = summarize(this.courses);
        const before = summarize(this.originalCourses).cgpa;
        const change = roundGpa(now.cgpa) - roundGpa(before);

        $('newCGPA').textContent = roundGpa(now.cgpa).toFixed(2);
        $('newExact').textContent = now.cgpa.toFixed(4);
        $('currentCGPA').textContent = roundGpa(before).toFixed(2);
        $('currentExact').textContent = before.toFixed(4);
        $('cgpaChange').textContent = (change < 0 ? '\u2212' : '+') + Math.abs(change).toFixed(2);
        $('totalCourses').textContent = now.courses;
        $('creditCourses').textContent = now.creditCourses;
        $('totalCredits').textContent = now.credits.toFixed(2);
        $('earnedCredits').textContent = now.earned.toFixed(2);

        // The sheet's own CGPA is the best check on how it was read.
        const { printedCGPA } = this.gradeSheetInfo;
        $('mismatch').hidden = printedCGPA == null || Math.abs(printedCGPA - roundGpa(before)) < 0.011;
        $('mismatch').textContent = `Your sheet says ${printedCGPA?.toFixed(2)}, but these courses add up to ${roundGpa(before).toFixed(2)}. Check the credits and grades below against it.`;

        this.unsaved = this.typed && this.courses.length > 0;
        this.updatePlan();
    }

    /** Refresh the retake ranking and the target result. */
    updatePlan() {
        const { rankRetakes, planTarget, letterFor, pointsToLetter } = GradeSheetUtils;
        $('plan').hidden = !this.courses.some(course => course.credits > 0);

        const points = Number($('retakeGrade').value);
        const letter = pointsToLetter(points);
        const ranked = rankRetakes(this.courses, points);
        $('retakeList').replaceChildren(...ranked.slice(0, 5).map(({ course, gain }) => {
            const item = $('retakeTemplate').content.cloneNode(true).firstElementChild;
            const button = item.querySelector('button');
            item.querySelector('.code').textContent = course.courseCode;
            item.querySelector('.title').textContent = course.title;
            item.querySelector('.repeated').hidden = !course.retakeType?.includes('RP');
            item.querySelector('.from').textContent = `${letterFor(course)} to ${letter}`;
            item.querySelector('.gain').textContent = gain < 0.005 ? '<0.01' : `+${gain.toFixed(2)}`;
            button.dataset.code = course.courseCode;
            button.setAttribute('aria-label', `Try ${letter} in ${course.courseCode}`);
            return item;
        }));
        $('retakeCount').textContent = ranked.length === 0 ? `Nothing left below ${letter}.`
            : ranked.length > 5 ? `Top 5 of ${ranked.length} courses below ${letter}.` : '';

        const { target, creditsLeft } = $('targetForm').elements;
        const goal = parseFloat(target.value);
        const left = parseFloat(creditsLeft.value);
        let result = 'Enter the credits you have left to take.';
        if (!(goal > 0 && goal <= 4)) result = 'Enter a target from 0.01 to 4.00.';
        else if (left > 0) {
            const { needed, letter: average, best } = planTarget(this.courses, goal, left);
            if (needed > 4) result = `Out of reach with these credits alone. Straight A's would give ${best.toFixed(2)}. Try some retakes too.`;
            else if (needed === 0) result = 'You stay above this target whatever you get.';
            else result = `You need an average of ${needed.toFixed(2)} (${average === 'A' ? 'A' : `${average} or better`}) over ${left} credits.`;
        } else if (creditsLeft.value !== '') result = 'Credits left must be more than 0.';
        if ($('targetResult').textContent !== result) $('targetResult').textContent = result;
    }

    /** Put the expected grade on the sheet, as if the retake had happened. */
    tryRetake(courseCode) {
        const input = document.querySelector(`tr[data-code="${courseCode}"] .points-input`);
        input.value = $('retakeGrade').value;
        this.updateGradePoints(input);
        ($('retakeList').querySelector('button') || $('retakeTitle')).focus();
        this.showMessage(`${courseCode} changed on the sheet below.`);
    }

    /** Show the letter for a row, striking out the old one if it changed. */
    updateRow(row, course) {
        const { letterFor } = GradeSheetUtils;
        const letter = letterFor(course);
        const oldLetter = letterFor(course, course.originalPoints);
        row.classList.toggle('edited', course.gradePoints !== course.originalPoints);
        row.classList.toggle('failed', letter === 'F');
        row.querySelector('.new-letter').textContent = letter;
        row.querySelector('.old-letter').textContent = letter === oldLetter ? '' : oldLetter;
    }

    updateGradePoints(input) {
        const row = input.closest('tr');
        const course = this.courses.find(c => c.courseCode === row.dataset.code);
        const points = parseFloat(input.value);
        const valid = points >= 0 && points <= 4;

        input.setAttribute('aria-invalid', String(!valid));
        row.querySelector('.points-error').hidden = valid;
        if (!valid) return; // the CGPA keeps using the last valid grade

        course.gradePoints = points;
        this.updateRow(row, course);
        this.updateSummary();
    }

    /** Credits are a correction, not a what-if, so the current CGPA uses them too. */
    updateCredits(input) {
        const row = input.closest('tr');
        const credits = parseFloat(input.value);
        const valid = credits >= 0 && credits <= 10;

        input.setAttribute('aria-invalid', String(!valid));
        row.querySelector('.credits-error').hidden = valid;
        if (!valid) return;

        row.querySelector('.assumed').hidden = true;
        for (const course of [...this.courses, ...this.originalCourses]) {
            if (course.courseCode === row.dataset.code) Object.assign(course, { credits, assumedCredits: false });
        }
        this.updateSummary();
    }

    displayResults() {
        $('addCourseForm').elements.code.setCustomValidity(''); // a duplicate may be gone now
        const table = $('courseTable');
        table.querySelectorAll('tbody').forEach(body => body.remove());

        for (const group of GradeSheetUtils.groupCourses(this.courses, this.gradeSheetInfo.semesterOrder)) {
            const body = $('semesterTemplate').content.cloneNode(true).firstElementChild;
            body.querySelector('th').textContent = group.name;
            for (const course of group.courses) {
                const row = $('courseTemplate').content.cloneNode(true).firstElementChild;
                const input = row.querySelector('.points-input');
                const error = row.querySelector('.points-error');
                row.dataset.code = course.courseCode;
                row.querySelector('.code').textContent = course.courseCode;
                row.querySelector('.title').textContent = course.title;
                const credits = row.querySelector('.credits-input');
                const creditsError = row.querySelector('.credits-error');
                credits.value = course.credits.toFixed(2);
                credits.setAttribute('aria-label', `Credits for ${course.courseCode}`);
                creditsError.id = `credits-error-${course.courseCode}`;
                credits.setAttribute('aria-describedby', creditsError.id);
                row.querySelector('.assumed').hidden = !course.assumedCredits;
                input.value = course.gradePoints.toFixed(2);
                input.setAttribute('aria-label', `Grade points for ${course.courseCode}`);
                error.id = `error-${course.courseCode}`;
                input.setAttribute('aria-describedby', error.id);
                row.querySelector('.remove-btn').setAttribute('aria-label', `Remove ${course.courseCode}`);
                this.updateRow(row, course);
                body.append(row);
            }
            table.append(body);
        }

        const { id, name } = this.gradeSheetInfo.student;
        $('sheetTitle').textContent = this.typed ? 'Your courses' : 'Your grade sheet';
        $('student').textContent = this.typed
            ? 'Add the courses you have finished below. Then change any grade to see what a retake would do.'
            : [name, id].filter(Boolean).join(', ');
        $('courseTable').hidden = this.courses.length === 0;
        this.updateSummary();
        document.body.classList.add('has-results');
        $('intro').hidden = true;
        $('results').hidden = false;
    }

    addCourse(form) {
        const { code, credits, points } = form.elements;
        const courseCode = GradeSheetUtils.cleanCode(code.value);
        if (this.courses.some(course => course.courseCode === courseCode)) {
            code.setCustomValidity(`${courseCode} is already on the sheet. Change its grade points there.`);
            code.reportValidity();
            return;
        }
        const course = {
            ...GradeSheetUtils.createCourse({
                courseCode,
                credits: parseFloat(credits.value),
                gradePoints: parseFloat(points.value)
            }),
            isPlanned: !this.typed
        };
        this.courses.push(course);
        if (this.typed) {
            this.originalCourses.push({ ...course });
        }
        form.reset();
        this.displayResults();
        code.focus();
        this.showMessage(`Added ${courseCode}.`);
    }

    deleteCourse(courseCode) {
        const take = (list) => {
            const index = list.findIndex(course => course.courseCode === courseCode);
            return index < 0 ? null : { list, index, course: list.splice(index, 1)[0] };
        };
        // A typed course was never on an official sheet, so removing it corrects the current CGPA too.
        const removed = [take(this.courses), this.typed ? take(this.originalCourses) : null].filter(Boolean);
        this.displayResults();
        $('sheetTitle').focus({ preventScroll: true }); // the focused button is gone
        this.showMessage(`Removed ${courseCode}.`, { undo: removed });
    }

    undoRemove() {
        const [{ course: { courseCode } }] = this.removed;
        for (const { list, index, course } of this.removed) list.splice(index, 0, course);
        this.displayResults();
        document.querySelector(`tr[data-code="${courseCode}"] .remove-btn`).focus();
        this.showMessage(`${courseCode} is back.`);
    }

    resetToOriginal() {
        const planned = this.courses.filter(course => course.isPlanned)
            .map(course => ({ ...course, gradePoints: course.originalPoints }));
        this.courses = [...this.originalCourses.map(course => ({ ...course })), ...planned];
        this.displayResults();
        this.showMessage(`Back to your original grades.${planned.length ? ' Courses you added are kept.' : ''}`);
    }

    exportName(extension) {
        const date = new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD
        const id = this.gradeSheetInfo.student.id;
        return extension === 'xlsx' ? `should-i-retake-analysis-${date}.xlsx` : `gradesheet_${id || 'export'}_${date}.pdf`;
    }

    async exportToExcel() {
        if (this.courses.length === 0) throw new UserError('There are no courses to download.');
        await GradeSheetPDF.loadScript(...SHEETJS);

        const { groupCourses, letterFor, summarize, roundGpa } = GradeSheetUtils;
        const now = summarize(this.courses);
        const before = summarize(this.originalCourses).cgpa;
        const courses = groupCourses(this.courses, this.gradeSheetInfo.semesterOrder).flatMap(group => group.courses);
        const sheet = XLSX.utils.aoa_to_sheet([
            ['Course Code', 'Credits', 'Grade Points', 'Grade', 'Course Title', 'Semester', 'Type'],
            ...courses.map(c => [
                c.courseCode, c.credits, c.gradePoints, letterFor(c), c.title, c.semesterName || '',
                c.isPlanned || this.typed ? 'Manual' : c.retakeType ? `Retake (${c.retakeType})` : 'From Grade Sheet'
            ]),
            [],
            ['SUMMARY'],
            ['Total Courses', now.courses],
            ['Credit Courses', now.creditCourses],
            ['Total Credits', now.credits],
            ['Earned Credits', now.earned],
            ['Current CGPA', roundGpa(before), Number(before.toFixed(4))],
            ['New CGPA', roundGpa(now.cgpa), Number(now.cgpa.toFixed(4))]
        ]);
        sheet['!cols'] = [16, 10, 13, 8, 44, 16, 18].map(wch => ({ wch }));
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, sheet, 'Course Analysis');
        XLSX.writeFile(workbook, this.exportName('xlsx'));
        this.unsaved = false;
        return 'Excel file downloaded.';
    }

    async exportToPDF() {
        if (this.courses.length === 0) throw new UserError('There are no courses to download.');
        const [logo] = await Promise.all([GradeSheetPDF.loadLogoDataUrl(), GradeSheetPDF.loadPdfLibraries()]);
        const data = GradeSheetUtils.buildGradeSheetData(this.gradeSheetInfo, this.courses);
        if (logo) {
            // 360 x 330 px image; the box keeps that shape
            data.institution = { ...data.institution, logo, logoWidthMm: 18, logoHeightMm: 16.5 };
        }
        GradeSheetPDF.generateGradeSheetPDF(data, this.exportName('pdf'));
        return 'PDF downloaded.';
    }

    showMessage(text, { error = false, sticky = false, undo = null } = {}) {
        const message = $('message');
        clearTimeout(this.messageTimer);
        this.removed = undo;
        $('undoBtn').hidden = !undo;
        $('messageText').textContent = text;
        message.classList.toggle('error', error);
        message.classList.add('show');
        if (!sticky) {
            const hide = () => {
                if (message.matches(':hover, :focus-within')) { // about to be used
                    this.messageTimer = setTimeout(hide, 2000);
                    return;
                }
                message.classList.remove('show');
                $('messageText').textContent = '';
            };
            this.messageTimer = setTimeout(hide, undo ? 15000 : error ? 10000 : 5000);
        }
    }
}

new GradeSheetAnalyzer();
