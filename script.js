const PDFJS_BUILD = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build'; // legacy: runs on older phones
const PDFJS = [`${PDFJS_BUILD}/pdf.min.mjs`, 'sha384-8Nzt4NtLKsO5Ksqwrdc+JzLh0297H8590bi0lcBPKcMRxReio/DNZsRsiBMZydqe'];
const PDFJS_WORKER = `${PDFJS_BUILD}/pdf.worker.min.mjs`;
// SheetJS publishes fixed versions only on its own CDN; cdnjs stops at 0.18.5.
const SHEETJS = ['https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js', 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT'];

const $ = (id) => document.getElementById(id);

const SAVED = 'should-i-retake:sheet'; // localStorage key, set only if the student asks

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
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    return GradeSheetUtils.parseSheetRows(XLSX.utils.sheet_to_json(sheet, { header: 1 }));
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
        this.remember = false; // keep a copy in this browser
        this.targetEdited = false;
        this.allRetakes = false;
        this.semester = null; // chosen in the add form; null means the next one
        this.trend = [];
        this.plans = [null, null]; // saved course lists, Plan A and Plan B
        this.initializeEventListeners();
        this.restore();
    }

    initializeEventListeners() {
        this.listenForFiles();
        this.listenToLayout();
        this.listenToSheet();
        this.listenToAddForm();
        this.listenToChanges();
        this.listenToPlanning();
        this.listenToActions();
        this.offerChrome();
    }

    listenForFiles() {
        const fileInput = $('fileInput');
        const pickFile = () => {
            // Head start while the file dialog is open.
            GradeSheetPDF.loadScript(...PDFJS).catch(() => {});
            fetch(PDFJS_WORKER).catch(() => {});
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
    }

    /** The section links at the bottom of a phone. */
    listenToLayout() {
        const links = [...$('jump').children];
        $('jump').addEventListener('click', (e) => {
            if (!e.target.hash) return;
            e.preventDefault();
            // The section is a fold itself, or holds one.
            const fold = document.querySelector(`${e.target.hash}.fold, ${e.target.hash} .fold`);
            if (fold) fold.open = true;
            location.replace(e.target.hash); // the Back button still leaves the page
        });
        const markSection = () => {
            const { scrollHeight } = document.documentElement;
            // The last section may be too short to ever reach the top.
            const atEnd = scrollY > 0 && scrollY + innerHeight >= scrollHeight - 2;
            const passed = links.filter(link => document.querySelector(link.hash).getBoundingClientRect().top <= innerHeight * 0.3);
            const current = (atEnd ? links : passed).at(-1);
            for (const link of links) link.setAttribute('aria-current', link === current);
        };
        document.addEventListener('scroll', markSection, { passive: true });
    }

    listenToSheet() {
        document.addEventListener('focusin', (e) => {
            if (e.target.matches('input[type="number"]')) e.target.select(); // type over it, without deleting first
        });
        const table = $('courseTable');
        table.addEventListener('input', (e) => this.updateField(e.target));
        table.addEventListener('change', (e) => {
            if (e.target.matches('.points-input')) this.settlePoints(e.target);
        });
        table.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && e.target.matches('input')) e.target.blur();
        });
        table.addEventListener('click', (e) => {
            if (e.target.closest('.remove-btn')) this.deleteCourse(e.target.closest('tr').dataset.code);
            const undo = e.target.closest('.undo-grade');
            if (undo) {
                const row = undo.closest('tr');
                this.undoGrade(row);
                row.querySelector('.letter-select').focus({ preventScroll: true }); // the pressed button is gone
            }
        });
    }

    listenToAddForm() {
        const form = $('addCourseForm');
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.addCourse(form);
        });
        const { code, points, letter, semester } = form.elements;
        const { GRADE_SCALE, closestGrade, pointsToLetter } = GradeSheetUtils;
        letter.replaceChildren(...['A+', ...GRADE_SCALE.map(grade => grade.letter)].map(name => new Option(name, name, name === 'A', name === 'A')));
        code.addEventListener('input', () => code.setCustomValidity(''));
        letter.addEventListener('input', () => {
            points.value = (GRADE_SCALE.find(grade => grade.letter === letter.value)?.points ?? 4).toFixed(2); // A+ is 4.00
        });
        points.addEventListener('input', () => {
            if (points.value !== '' && points.validity.valid) letter.value = pointsToLetter(Number(points.value));
        });
        points.addEventListener('change', () => {
            if (points.value === '' || !points.validity.valid) return;
            const typed = Number(points.value);
            points.value = closestGrade(typed).points.toFixed(2);
            this.tellClosest(typed);
        });
        semester.addEventListener('input', () => { this.semester = semester.value; });
    }

    /** The list of changes edits the course's own row on the sheet, then shows what the row ended up with. */
    listenToChanges() {
        const changes = $('changes');
        const FIELDS = ['.credits-input', '.points-input', '.letter-select'];
        const twin = (field) => this.rowOf(field.closest('li').dataset.course)
            .querySelector(FIELDS.find(selector => field.matches(selector)));
        changes.addEventListener('input', (e) => {
            const field = twin(e.target);
            field.value = e.target.value;
            this.updateField(field);
            this.updateChanges(); // an invalid number stops before this
        });
        changes.addEventListener('change', (e) => {
            const field = twin(e.target);
            if (field.matches('.points-input')) this.settlePoints(field);
            e.target.value = field.value;
        });
        changes.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && e.target.matches('input')) e.target.blur();
        });
        changes.addEventListener('focusout', (e) => {
            // A course put back by hand stays listed until the student leaves it.
            const item = e.target.closest('li');
            if (item && !item.contains(e.relatedTarget)) setTimeout(() => this.updateChanges());
        });
        changes.addEventListener('click', (e) => {
            const item = e.target.closest('button')?.closest('li');
            if (!item) return;
            const code = item.dataset.course;
            const summary = changes.querySelector('summary');
            summary.focus({ preventScroll: true }); // the pressed button is about to go
            const course = this.courses.find(c => c.courseCode === code);
            if (!this.originalCourses.some(c => c.courseCode === code)) this.deleteCourse(code);
            else if (!course || course.isPlanned) this.putBack(code); // removed, and maybe added again
            else this.undoGrade(this.rowOf(code));
            (changes.hidden ? $('sheetTitle') : summary).focus({ preventScroll: true });
        });
    }

    /** Retakes, target, saved plans and the chart. */
    listenToPlanning() {
        $('retakeGrade').addEventListener('change', () => this.updatePlan());
        $('retakeList').addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (button) this.tryRetake(button.dataset.code);
        });
        $('moreRetakes').addEventListener('click', () => {
            this.allRetakes = !this.allRetakes;
            this.updatePlan();
        });
        const { degree } = $('targetForm').elements;
        for (const { department, name } of GradeSheetUtils.PROGRAMS) {
            let group = [...degree.children].find(child => child.label === department && child.matches('optgroup'));
            if (!group) {
                group = document.createElement('optgroup');
                group.label = department;
                degree.append(group);
            }
            group.append(new Option(name));
        }
        $('targetForm').addEventListener('input', (e) => {
            if (e.target.name === 'target') this.targetEdited = true;
            if (e.target === degree && degree.value) this.setDegree(degree.value);
            this.updateSummary();
        });
        $('compare').addEventListener('click', (e) => {
            const { save, open } = e.target.dataset;
            if (save) this.savePlan(Number(save));
            if (open) this.openPlan(Number(open));
        });
        $('targetForm').addEventListener('submit', (e) => e.preventDefault());

        $('trendPlot').addEventListener('pointermove', (e) => this.pointAtTrend(e));
        $('trendPlot').addEventListener('pointerdown', (e) => this.pointAtTrend(e));
        $('trendPlot').addEventListener('pointerleave', (e) => {
            if (e.pointerType !== 'touch') this.showTrendPoint(this.trend.length - 1); // a tapped semester stays
        });
    }

    listenToActions() {
        $('rememberBtn').addEventListener('click', () => this.toggleRemember());
        window.addEventListener('storage', (e) => {
            // Forgotten in another tab: do not save it again from this one.
            if ((e.key === SAVED || e.key === null) && e.newValue === null) this.setRemember(false);
        });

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

    /** Browsers inside other apps can block files and downloads. Android can hand the page to Chrome. */
    offerChrome() {
        const { userAgent } = navigator;
        if (!/FBAN|FBAV|FB_IAB|Instagram|Messenger|WhatsApp|LinkedInApp|; wv\)/.test(userAgent)) return;
        const android = /Android/.test(userAgent);
        const { host, pathname, protocol } = location;
        $('inApp').hidden = false;
        $('openChrome').hidden = !android;
        $('openMenu').hidden = android;
        $('openChrome').href = `intent://${host}${pathname}#Intent;scheme=${protocol.slice(0, -1)};package=com.android.chrome;end`;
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
        // Phones can hand over a file without its extension, so the type counts too.
        const isPDF = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
        if (!isPDF && !/\.xlsx$/i.test(file.name) && !/spreadsheetml/.test(file.type)) {
            this.showMessage('Choose a PDF from BRACU, or an Excel file (.xlsx) you downloaded here.', { error: true });
            return;
        }
        const typedCourses = this.unsaved || (this.typed && this.remember && this.courses.length > 0);
        if (typedCourses && !confirm('Opening a file replaces the courses you typed in. Continue?')) return;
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
                    : 'No courses found in this file. Use an Excel file you downloaded here, and keep its first row.');
            }
            // Assigned only on success, so a bad file never wipes the sheet already open.
            this.typed = this.targetEdited = this.allRetakes = false;
            this.semester = null;
            this.plans = [null, null];
            this.setDegree(GradeSheetUtils.findProgram(result.gradeSheetInfo.student.program)?.name);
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
        this.plans = [null, null];
        this.setDegree();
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

        if (!this.targetEdited) $('targetForm').elements.target.value = GradeSheetUtils.suggestTarget(before).toFixed(2);
        this.updateSemesters();
        this.updateCompare(now.cgpa);
        this.updateChanges();
        this.save();
        this.unsaved = this.typed && this.courses.length > 0 && !this.remember;
        this.updatePlan();
    }

    /** Choose a program by name and take its credits, or clear both. */
    setDegree(name = '') {
        const { degree, degreeCredits } = $('targetForm').elements;
        degree.value = name;
        degreeCredits.value = GradeSheetUtils.PROGRAMS.find(program => program.name === name)?.credits ?? '';
    }

    /** Credits still to earn with these courses: null if the total is unknown, NaN if it is not usable. */
    creditsLeft(courses) {
        const { degreeCredits } = $('targetForm').elements;
        if (degreeCredits.value === '' && !degreeCredits.validity.badInput) return null;
        const total = parseFloat(degreeCredits.value);
        return total >= 1 && total <= 400 ? Math.max(0, total - GradeSheetUtils.summarize(courses).earned) : NaN;
    }

    /** Honours line, and the two saved plans. */
    updateCompare(cgpa) {
        const { PROGRAMS, standing, summarize, roundGpa, describeChanges } = GradeSheetUtils;
        const program = PROGRAMS.find(({ name }) => name === $('targetForm').elements.degree.value);
        const bachelor = !program || program.level === 'BACHELOR';
        $('standing').hidden = !bachelor || summarize(this.courses).credits === 0;
        $('standing').textContent = standing(cgpa);

        $('compare').hidden = this.courses.length === 0 && !this.plans.some(Boolean);
        this.plans.forEach((plan, i) => {
            const cell = (row) => $(row).cells[i + 1];
            const left = plan && this.creditsLeft(plan);
            cell('planCgpa').className = plan ? 'saved' : '';
            cell('planCgpa').textContent = plan ? roundGpa(summarize(plan).cgpa).toFixed(2) : 'Not saved';
            cell('planLeft').textContent = Number.isFinite(left) && plan ? String(Number(left.toFixed(2))) : '';
            const changes = plan ? describeChanges(this.originalCourses, plan) : [];
            cell('planChanges').replaceChildren(...(plan && changes.length === 0 ? ['None'] : changes).map(text => {
                const line = document.createElement('div');
                line.textContent = text;
                return line;
            }));
            $('compare').querySelector(`[data-open="${i}"]`).hidden = !plan;
        });
        $('planChanges').hidden = !this.plans.some(Boolean);
        $('planLeft').hidden = !this.plans.some(Boolean) || !Number.isFinite(this.creditsLeft([]) ?? NaN);
    }

    savePlan(index) {
        this.plans[index] = this.courses.map(course => ({ ...course }));
        this.updateSummary();
        this.showMessage(`Saved as Plan ${'AB'[index]}.`);
    }

    openPlan(index) {
        const { describeChanges } = GradeSheetUtils;
        const known = [this.originalCourses, ...this.plans.filter(Boolean)]
            .some(list => describeChanges(list, this.courses).length === 0);
        if (!known && !confirm('Your current changes are not saved as a plan. Replace them?')) return;
        this.courses = this.plans[index].map(course => ({ ...course }));
        this.displayResults();
        this.showMessage(`Plan ${'AB'[index]} is on the sheet.`);
    }

    /** Refresh the retake ranking and the target result. */
    updatePlan() {
        const { rankRetakes, planTarget, planRetakes, letterFor, pointsToLetter, summarize, roundGpa } = GradeSheetUtils;
        const { credits, earned, failed, cgpa } = summarize(this.courses);
        $('plan').hidden = $('jump').hidden = credits === 0;

        const points = Number($('retakeGrade').value);
        const letter = pointsToLetter(points);
        const ranked = rankRetakes(this.courses, points);
        $('retakeList').replaceChildren(...ranked.slice(0, this.allRetakes ? undefined : 3).map(({ course, gain, limit }) => {
            const item = $('retakeTemplate').content.cloneNode(true).firstElementChild;
            const button = item.querySelector('button');
            item.querySelector('.code').textContent = course.courseCode;
            item.querySelector('.title').textContent = course.title;
            item.querySelector('.limit').hidden = !limit;
            item.querySelector('.limit').textContent = limit === 'late' ? 'Past the two-semester limit to repeat' : 'Already repeated once, the limit';
            item.querySelector('.from').textContent = `${letterFor(course)} to ${letter}`;
            item.querySelector('.gain').textContent = gain < 0.005 ? '<0.01' : `+${gain.toFixed(2)}`;
            button.dataset.code = course.courseCode;
            button.setAttribute('aria-label', `Try ${letter} in ${course.courseCode}`);
            return item;
        }));
        $('retakeCount').textContent = ranked.length === 0 ? `Nothing left below ${letter}.` : '';
        const more = $('moreRetakes');
        more.hidden = ranked.length <= 3;
        more.textContent = this.allRetakes ? 'Show the best 3 only' : `Show all ${ranked.length} courses below ${letter}`;
        more.setAttribute('aria-expanded', String(this.allRetakes));

        const { target, semesterCredits } = $('targetForm').elements;
        const goal = parseFloat(target.value);
        const known = this.creditsLeft(this.courses);
        const left = known ?? 0;
        const validGoal = goal > 0 && goal <= 4;
        const validLeft = !Number.isNaN(left);
        const show = (number) => String(Number(number.toFixed(2)));
        const orBetter = (grade) => (grade === 'A' ? 'A' : `${grade} or better`);
        $('creditsLeft').textContent = known === null ? 'Choose your degree or enter its credits to see how many are left.'
            : !validLeft ? 'Use 1 to 400 for degree credits.'
                : left === 0 ? `All credits earned: ${show(earned)}.`
                    : `${show(left)} credits left, after ${show(earned)} earned.` +
                        (failed > 0 ? ' That includes the courses you failed.' : '');
        const { needed, letter: average, best } = left > 0 ? planTarget(this.courses, goal, left) : {};
        const reached = left > 0 ? needed === 0 : roundGpa(cgpa) >= goal;
        const steps = validGoal && validLeft && !reached ? planRetakes(this.courses, goal, left, points) : [];

        let result;
        if (!validGoal) result = 'Enter a target from 0.01 to 4.00.';
        else if (!validLeft) result = '';
        else if (left > 0) {
            if (reached) result = 'You stay at or above this target whatever you get.';
            else if (needed > 4) result = `Out of reach with these credits alone. Straight A's would give ${best.toFixed(2)}.`;
            else result = `You need an average of ${needed.toFixed(2)} (${orBetter(average)}) over ${show(left)} credits.`;
        } else if (reached) result = 'You are already at this target.';
        else if (steps.at(-1)?.cgpa >= goal) {
            result = `${steps.length} ${steps.length === 1 ? 'retake' : 'retakes'} with ${letter} would be enough.`;
        } else result = `Retakes with ${letter} are not enough${known === null ? ' by themselves' : ', and no credits are left'}.`;
        if ($('targetResult').textContent !== result) $('targetResult').textContent = result;

        const taking = parseFloat(semesterCredits.value);
        let semester = '';
        if (!(taking >= 1 && taking <= 30)) {
            if (semesterCredits.value !== '' || semesterCredits.validity.badInput) semester = 'Use 1 to 30 credits.';
        } else if (validGoal) {
            const now = planTarget(this.courses, goal, taking, true);
            const aim = `${goal.toFixed(2)} this semester`;
            if (now.needed === 0) semester = `You stay at or above ${aim} whatever you get.`;
            else if (now.needed > 4) semester = `You cannot reach ${aim}. Straight A's would give ${now.best.toFixed(2)}.`;
            else semester = `You need a semester GPA of ${now.needed.toFixed(2)} (${orBetter(now.letter)}) to reach ${goal.toFixed(2)}.`;
        }
        if ($('semesterResult').textContent !== semester) $('semesterResult').textContent = semester;

        $('targetPlan').hidden = steps.length === 0;
        $('targetRetake').textContent = `Retake with ${letter}`;
        $('targetValue').textContent = left > 0 ? 'Then average' : 'CGPA';
        $('targetPlan').tBodies[0].replaceChildren(...steps.slice(0, 5).map((step, i) => {
            const row = document.createElement('tr');
            row.insertCell().textContent = (i > 0 ? 'and ' : '') + step.courseCode;
            row.insertCell().textContent = left > 0
                ? (step.needed > 4 ? 'Out of reach' : step.needed === 0 ? 'Any' : step.needed.toFixed(2))
                : step.cgpa.toFixed(2);
            return row;
        }));
    }

    /** GPA and CGPA in the semester headings, and the chart made from them. */
    updateSemesters() {
        const { semesters } = GradeSheetUtils.buildGradeSheetData(this.gradeSheetInfo, this.courses);
        [...$('courseTable').tBodies].forEach((body, i) => {
            const { semAttempted, gpa, cgpa } = semesters[i].summary;
            body.querySelector('.semester-gpa').textContent = semesters.length > 1 && semAttempted > 0
                ? `GPA ${gpa.toFixed(2)}, CGPA ${cgpa.toFixed(2)}` : '';
        });

        // Both lists share the axis: a planned semester is only in one, a removed one only in the other.
        const original = GradeSheetUtils.buildGradeSheetData(this.gradeSheetInfo, this.originalCourses).semesters;
        const find = (list, name) => list.find(semester => semester.name === name && semester.summary.cumAttempted > 0)?.summary;
        this.trend = this.gradeSheetInfo.semesterOrder
            .map(name => ({ name, now: find(semesters, name), before: find(original, name) }))
            .filter(({ now, before }) => now || before);
        $('trend').hidden = this.trend.length < 2;
        if (this.trend.length < 2) return;

        this.trendChanged = this.trend.some(({ now, before }) => now?.cgpa !== before?.cgpa);
        $('trendLegend').hidden = !this.trendChanged;
        const values = this.trend.flatMap(({ now, before }) => [now, before]).filter(Boolean).map(({ cgpa }) => cgpa);
        const min = Math.min(...values);
        const max = Math.max(...values);
        const step = [0.1, 0.2, 0.5].find(size => max - min <= size * 3) || 1;
        const high = Math.min(4, (Math.floor(max / step + 1e-6) + 1) * step);
        const low = Math.max(0, Math.min(Math.floor(min / step + 1e-6) * step, high - step));
        this.trendTop = (cgpa) => (high - cgpa) / (high - low) * 100;
        const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);
        $('trendTicks').replaceChildren(...ticks.map(value => {
            const tick = document.createElement('span');
            tick.style.top = `${this.trendTop(value)}%`;
            tick.textContent = value.toFixed(1);
            return tick;
        }));
        const line = (key) => this.trend.flatMap((semester, i) =>
            (semester[key] ? `${this.trendLeft(i)},${this.trendTop(semester[key].cgpa)}` : [])).join(' ');
        $('trendLine').setAttribute('points', line('now'));
        $('trendBefore').setAttribute('points', this.trendChanged ? line('before') : '');
        $('trendFirst').textContent = this.trend[0].name;
        $('trendLast').textContent = this.trend.at(-1).name;
        const list = (key) => this.trend.filter(semester => semester[key])
            .map(semester => `${semester.name} ${semester[key].cgpa.toFixed(2)}`).join(', ');
        $('trendPlot').setAttribute('aria-label', this.trendChanged
            ? `CGPA with your changes: ${list('now')}. Original CGPA: ${list('before')}.` : `CGPA: ${list('now')}.`);
        this.showTrendPoint(this.trend.length - 1);
    }

    trendLeft(index) {
        return index / (this.trend.length - 1) * 100;
    }

    pointAtTrend(event) {
        const { left, width } = $('trendPlot').getBoundingClientRect();
        const index = Math.round((event.clientX - left) / width * (this.trend.length - 1));
        this.showTrendPoint(Math.max(0, Math.min(this.trend.length - 1, index)));
    }

    showTrendPoint(index) {
        const { name, now, before } = this.trend[index];
        const gpa = now?.semAttempted > 0 ? now.gpa.toFixed(2) : '';
        $('trendReadout').textContent = !now ? `Originally ${before.cgpa.toFixed(2)} after ${name}`
            : `${now.cgpa.toFixed(2)} after ${name}` + (this.trendChanged && before
                ? `, originally ${before.cgpa.toFixed(2)}.${gpa && ` Semester GPA ${gpa}.`}`
                : gpa && `, with a semester GPA of ${gpa}`);
        $('trendCursor').style.left = `${this.trendLeft(index)}%`;
        for (const [id, summary] of [['trendDot', now], ['trendBeforeDot', this.trendChanged && before]]) {
            $(id).hidden = !summary;
            if (!summary) continue;
            $(id).style.left = `${this.trendLeft(index)}%`;
            $(id).style.top = `${this.trendTop(summary.cgpa)}%`;
        }
    }

    /** Keep the copy in this browser up to date, if the student asked for one. */
    save() {
        if (!this.remember) return;
        const { typed, gradeSheetInfo, originalCourses, courses, plans } = this;
        const { degree, degreeCredits } = $('targetForm').elements;
        try {
            localStorage.setItem(SAVED, JSON.stringify({
                typed, gradeSheetInfo, originalCourses, courses, plans, degree: [degree.value, degreeCredits.value]
            }));
        } catch (error) {
            console.error(error);
            this.setRemember(false);
            this.showMessage('This browser did not allow saving, so your latest changes are not remembered.', { error: true });
        }
    }

    setRemember(on) {
        this.remember = on;
        this.unsaved = this.typed && this.courses.length > 0 && !on;
        $('rememberNote').textContent = on ? 'Saved in this browser, where anyone using it can see it.' : '';
        $('rememberBtn').textContent = on ? 'Forget this sheet' : 'Remember on this device';
    }

    toggleRemember() {
        if (this.remember) {
            localStorage.removeItem(SAVED);
            this.setRemember(false);
            this.showMessage('Removed from this browser. It stays open until you close the page.');
            return;
        }
        this.setRemember(true);
        this.save();
        if (this.remember) this.showMessage('Saved. It will open by itself next time.');
    }

    /** Open the copy saved in this browser, if there is one. */
    restore() {
        try {
            const saved = JSON.parse(localStorage.getItem(SAVED));
            if (!saved) return;
            const { typed, gradeSheetInfo, originalCourses, courses, plans, degree } = saved;
            const usable = [courses, originalCourses, ...plans.map(plan => plan ?? [])].flat().every(course =>
                typeof course.courseCode === 'string' &&
                [course.credits, course.gradePoints, course.originalPoints].every(Number.isFinite));
            if (!usable || !gradeSheetInfo.student || !Array.isArray(gradeSheetInfo.semesterOrder)) {
                throw new Error('The saved sheet is not readable');
            }
            Object.assign(this, { typed, gradeSheetInfo, originalCourses, courses, plans });
            this.setDegree(degree[0]);
            $('targetForm').elements.degreeCredits.value = degree[1];
        } catch (error) {
            console.error(error); // storage blocked or damaged: start with the empty page
            return;
        }
        this.setRemember(true);
        this.displayResults();
        this.showMessage('Opened the sheet saved in this browser.');
    }

    /** Put the expected grade on the sheet, as if the retake had happened. */
    tryRetake(courseCode) {
        const input = this.rowOf(courseCode).querySelector('.points-input');
        input.value = $('retakeGrade').value;
        this.updateGradePoints(input);
        ($('retakeList').querySelector('button') || $('retakeTitle')).focus();
        this.showMessage(`${courseCode} changed on the sheet below.`);
    }

    /** Show the letter for a row, striking out the old grade if it changed. */
    updateRow(row, course) {
        const { letterFor } = GradeSheetUtils;
        const letter = letterFor(course);
        const oldLetter = letterFor({ ...course, pickedLetter: null }, course.originalPoints);
        row.classList.toggle('edited', course.gradePoints !== course.originalPoints || letter !== oldLetter);
        row.classList.toggle('failed', letter === 'F');
        row.querySelector('.letter-select').value = letter;
        row.querySelector('.old-points').textContent = course.gradePoints === course.originalPoints ? '' : course.originalPoints.toFixed(2);
        row.querySelector('.old-letter').textContent = letter === oldLetter ? '' : oldLetter;
        for (const button of row.querySelectorAll('.undo-grade')) {
            button.hidden = button.textContent.trim() === '';
            button.setAttribute('aria-label', `Put ${course.courseCode} back to ${oldLetter}`);
        }
    }

    /** Put one course back to the grade on the sheet. */
    undoGrade(row) {
        const courseCode = row.dataset.code;
        const course = this.courses.find(c => c.courseCode === courseCode);
        const original = (!course.isPlanned && this.originalCourses.find(c => c.courseCode === courseCode)) || course;
        // The credits too: a W is given some when it gets a grade.
        const { credits, assumedCredits } = original;
        Object.assign(course, { gradePoints: course.originalPoints, pickedLetter: null, credits, assumedCredits });
        for (const [name, value] of [['points', course.gradePoints], ['credits', credits]]) {
            const input = row.querySelector(`.${name}-input`);
            input.value = value.toFixed(2);
            input.setAttribute('aria-invalid', 'false');
            row.querySelector(`.${name}-error`).hidden = true;
        }
        row.querySelector('.assumed').hidden = !assumedCredits;
        this.updateRow(row, course);
        this.updateSummary();
        this.showMessage(`${courseCode} is back to ${GradeSheetUtils.letterFor(course)}.`);
    }

    /** The row of a course on the sheet, or null once it is removed. */
    rowOf(courseCode) {
        return document.querySelector(`#courseTable tr[data-code="${courseCode}"]`);
    }

    /** Return a removed course to its place, with the grade on the sheet. */
    putBack(courseCode) {
        this.courses = this.courses.filter(course => course.courseCode !== courseCode);
        const position = this.originalCourses.findIndex(course => course.courseCode === courseCode);
        // Before the first course that followed it and is still here, or last.
        const following = new Set(this.originalCourses.slice(position + 1).map(course => course.courseCode));
        const next = this.courses.findIndex(course => following.has(course.courseCode));
        this.courses.splice(next < 0 ? this.courses.length : next, 0, { ...this.originalCourses[position] });
        this.displayResults();
        this.showMessage(`${courseCode} is back.`);
    }

    /** Every course that differs from the sheet, with its fields, so it can be changed again or put back. */
    updateChanges() {
        const { describeChanges } = GradeSheetUtils;
        const list = $('changes').querySelector('ul');
        const codes = describeChanges(this.originalCourses, this.courses).map(line => line.split(' ')[0]);
        const kept = new Map([...list.children].map(item => [item.dataset.course, item]));
        $('changes').querySelector('summary').textContent = `${codes.length} ${codes.length === 1 ? 'change' : 'changes'} to your sheet`;

        // The item being used stays where it is, or the keyboard would close halfway through a number.
        for (const [code, item] of kept) {
            if (!codes.includes(code) && !item.contains(document.activeElement)) item.remove();
        }
        for (const code of codes) {
            if (!kept.has(code)) {
                const item = $('changeTemplate').content.cloneNode(true).firstElementChild;
                item.dataset.course = code;
                list.append(item);
            }
        }
        $('changes').hidden = list.children.length === 0;

        for (const item of list.children) this.fillChange(item);
    }

    /** Copy a course's row on the sheet into its item in the list of changes. */
    fillChange(item) {
        const { letterFor } = GradeSheetUtils;
        const code = item.dataset.course;
        const row = this.rowOf(code);
        const original = this.originalCourses.find(course => course.courseCode === code);
        const state = !row ? 'Removed' : original ? '' : 'Added';
        item.querySelector('.code').textContent = code;
        item.querySelector('.state').textContent = state;
        item.querySelector('.was').textContent = state ? '' : `${original.gradePoints.toFixed(2)} ${letterFor(original)}`;
        const button = item.querySelector('button');
        button.classList.toggle('removes', state === 'Added');
        button.setAttribute('aria-label', state === 'Removed' ? `Put ${code} back on the sheet`
            : state === 'Added' ? `Remove ${code}` : `Put ${code} back to ${letterFor(original)}`);

        for (const field of item.querySelectorAll('input, select')) field.hidden = !row;
        const error = item.querySelector('.field-error');
        error.textContent = '';
        if (row) {
            for (const name of ['credits', 'points']) {
                const input = item.querySelector(`.${name}-input`);
                const source = row.querySelector(`.${name}-input`);
                const invalid = source.getAttribute('aria-invalid') === 'true';
                if (input !== document.activeElement) input.value = source.value;
                input.setAttribute('aria-label', source.getAttribute('aria-label'));
                input.setAttribute('aria-invalid', String(invalid));
                if (invalid) error.textContent = row.querySelector(`.${name}-error`).textContent;
            }
            const select = item.querySelector('.letter-select');
            const source = row.querySelector('.letter-select');
            if (select.length === 0) select.append(...[...source.options].map(({ value }) => new Option(value)));
            select.value = source.value;
            select.setAttribute('aria-label', source.getAttribute('aria-label'));
        }
        error.hidden = error.textContent === '';
    }

    /** Apply what was typed or picked in one field of the sheet. */
    updateField(field) {
        if (field.matches('.points-input')) this.updateGradePoints(field);
        else if (field.matches('.letter-select')) this.updateLetter(field);
        else this.updateCredits(field);
    }

    /** `letter` is the one picked from the list, for when the points alone cannot tell it, like A and A+. */
    updateGradePoints(input, letter = null) {
        const row = input.closest('tr');
        const course = this.courses.find(c => c.courseCode === row.dataset.code);
        const points = parseFloat(input.value);
        const valid = points >= 0 && points <= 4;

        input.setAttribute('aria-invalid', String(!valid));
        row.querySelector('.points-error').hidden = valid;
        if (!valid) return; // the CGPA keeps using the last valid grade

        course.gradePoints = points;
        course.pickedLetter = letter;
        const credits = GradeSheetUtils.creditsOnceGraded(course);
        if (credits) {
            Object.assign(course, { credits, assumedCredits: true });
            row.querySelector('.credits-input').value = credits.toFixed(2);
            row.querySelector('.assumed').hidden = false;
        }
        this.updateRow(row, course);
        this.updateSummary();
    }

    /** BRACU has no grade between two letters, so typed points move to the closest one. */
    settlePoints(input) {
        const course = this.courses.find(c => c.courseCode === input.closest('tr').dataset.code);
        const typed = parseFloat(input.value);
        // What the sheet itself printed stays, even if it is from another scale.
        if (!(typed >= 0 && typed <= 4) || typed.toFixed(2) === course.originalPoints.toFixed(2)) return;
        const { points } = GradeSheetUtils.closestGrade(typed);
        input.value = points.toFixed(2);
        if (points !== typed) this.updateGradePoints(input);
        this.tellClosest(typed);
    }

    /** Say so if typed points were moved. */
    tellClosest(typed) {
        const { points, letter } = GradeSheetUtils.closestGrade(typed);
        if (points !== typed) this.showMessage(`${typed} is not a BRACU grade. Changed to ${points.toFixed(2)} (${letter}).`);
    }

    /** Picking a letter is the same as typing its points. */
    updateLetter(select) {
        const row = select.closest('tr');
        const course = this.courses.find(c => c.courseCode === row.dataset.code);
        const grade = GradeSheetUtils.GRADE_SCALE.find(({ letter }) => letter === select.value);
        const input = row.querySelector('.points-input');
        // Letters outside the scale are A+, and a code such as P or W when the sheet has one.
        input.value = (grade ? grade.points : select.value === 'A+' ? 4 : course.originalPoints).toFixed(2);
        this.updateGradePoints(input, grade || select.value === 'A+' ? select.value : null);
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
        for (const course of [this.courses, this.originalCourses, ...this.plans].flatMap(list => list ?? [])) {
            if (course.courseCode === row.dataset.code) Object.assign(course, { credits, assumedCredits: false });
        }
        this.updateSummary();
    }

    buildRow(course) {
        const { GRADE_SCALE, letterFor } = GradeSheetUtils;
        const { courseCode } = course;
        const row = $('courseTemplate').content.cloneNode(true).firstElementChild;
        row.dataset.code = courseCode;
        row.querySelector('.code').textContent = courseCode;
        row.querySelector('.title').textContent = course.title;
        for (const [name, label, value] of [['credits', 'Credits', course.credits], ['points', 'Grade points', course.gradePoints]]) {
            const input = row.querySelector(`.${name}-input`);
            const error = row.querySelector(`.${name}-error`);
            error.id = `${name}-error-${courseCode}`;
            input.value = value.toFixed(2);
            input.setAttribute('aria-label', `${label} for ${courseCode}`);
            input.setAttribute('aria-describedby', error.id);
        }
        row.querySelector('.assumed').hidden = !course.assumedCredits;
        row.querySelector('.remove-btn').setAttribute('aria-label', `Remove ${courseCode}`);

        // A printed code, like P or W, comes first, so it can be picked again.
        const letters = ['A+', ...GRADE_SCALE.map(({ letter }) => letter)];
        const printed = letterFor({ ...course, pickedLetter: null }, course.originalPoints);
        const select = row.querySelector('.letter-select');
        select.replaceChildren(...(letters.includes(printed) ? letters : [printed, ...letters]).map(letter => new Option(letter)));
        select.setAttribute('aria-label', `Grade for ${courseCode}`);
        this.updateRow(row, course);
        return row;
    }

    /** Draw the whole sheet again. */
    displayResults() {
        $('addCourseForm').elements.code.setCustomValidity(''); // a duplicate may be gone now
        const table = $('courseTable');
        table.querySelectorAll('tbody').forEach(body => body.remove());

        for (const group of GradeSheetUtils.groupCourses(this.courses, this.gradeSheetInfo.semesterOrder)) {
            const body = $('semesterTemplate').content.cloneNode(true).firstElementChild;
            body.querySelector('.semester-name').textContent = group.name;
            body.append(...group.courses.map(course => this.buildRow(course)));
            table.append(body);
        }

        const { names, next } = GradeSheetUtils.semesterChoices(
            this.gradeSheetInfo.semesterOrder, this.typed ? [] : this.originalCourses);
        const { semester } = $('addCourseForm').elements;
        semester.replaceChildren(new Option('Not set', ''), ...names.map(name => new Option(name)));
        semester.value = this.semester ?? next;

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
        const { code, credits, points, letter, semester } = form.elements;
        const courseCode = GradeSheetUtils.cleanCode(code.value);
        if (this.courses.some(course => course.courseCode === courseCode)) {
            code.setCustomValidity(`${courseCode} is already on the sheet. Change its grade points there.`);
            code.reportValidity();
            return;
        }
        const course = {
            ...GradeSheetUtils.createCourse({
                courseCode,
                grade: letter.value === 'A+' ? 'A+' : '', // points say the rest
                credits: parseFloat(credits.value),
                gradePoints: GradeSheetUtils.closestGrade(parseFloat(points.value)).points,
                semesterName: semester.value || null
            }),
            isPlanned: !this.typed
        };
        this.courses.push(course);
        if (this.typed) {
            this.originalCourses.push({ ...course });
        }
        this.semester = semester.value; // the next course is probably in the same one
        if (course.semesterName) {
            this.gradeSheetInfo.semesterOrder =
                GradeSheetUtils.addSemester(this.gradeSheetInfo.semesterOrder, course.semesterName);
        }
        form.reset();
        this.displayResults();
        code.focus();
        this.showMessage(`Added ${courseCode} with ${course.gradePoints.toFixed(2)} (${GradeSheetUtils.letterFor(course)}).`);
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
        this.rowOf(courseCode).querySelector('.remove-btn').focus();
        this.showMessage(`${courseCode} is back.`);
    }

    resetToOriginal() {
        // A course that was removed and added again is back with its original grade, not listed twice.
        const onSheet = new Set(this.originalCourses.map(course => course.courseCode));
        const planned = this.courses.filter(course => course.isPlanned && !onSheet.has(course.courseCode))
            .map(course => ({ ...course, gradePoints: course.originalPoints, pickedLetter: null }));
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
        await GradeSheetPDF.download(GradeSheetUtils.buildGradeSheetData(this.gradeSheetInfo, this.courses), this.exportName('pdf'));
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
navigator.serviceWorker?.register('sw.js').catch(() => {}); // only for use without internet
