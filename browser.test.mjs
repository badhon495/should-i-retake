// Opens the site in a real Chrome and uses it like a student would. Needs Chrome, and
// internet for the PDF and Excel libraries. Set CHROME if Chrome has another name.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = [process.env.CHROME, 'google-chrome', 'chromium', 'chromium-browser']
    .find(name => name && spawnSync(name, ['--version']).status === 0);
// GitHub always has Chrome, so a missing one there is a failure, not a reason to skip.
const skip = !CHROME && !process.env.CI && 'Chrome was not found';

const SHEET = `Student ID : 00000000 UNDERGRADUATE PROGRAM
Name : SAMPLE STUDENT PROGRAM: BACHELOR OF SCIENCE IN COMPUTER SCIENCE
SEMESTER: SPRING 2024
CSE110 PROGRAMMING LANGUAGE I 3.00 B 3.00
MAT120 INTEGRAL CALCULUS 0.00 F 0.00
CSE111 PROGRAMMING LANGUAGE II 0.00 W 0.00
SEMESTER: SUMMER 2024
PHY111 PRINCIPLES OF PHYSICS I 3.00 C 2.00
ENG102 ENGLISH COMPOSITION I 3.00 A 4.00`; // CGPA 2.25 over 12 credits

let server, chrome, socket, url, folder;
let lastId = 0;
const waiting = new Map();
const errors = [];

function send(method, params = {}) {
    return new Promise((resolve, reject) => {
        waiting.set(++lastId, { resolve, reject });
        socket.send(JSON.stringify({ id: lastId, method, params }));
    });
}

/** Run a function in the page and return its result. */
async function page(run, ...args) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression: `(${run})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
}

async function until(run, ...args) {
    for (let i = 0; i < 300; i++) {
        if (await page(run, ...args).catch(() => false)) return; // the page may be changing
        await sleep(50);
    }
    throw new Error(`Never became true: ${run}`);
}

const text = (selector) => page(s => document.querySelector(s).textContent.trim(), selector);
const value = (selector) => page(s => document.querySelector(s).value, selector);
const click = (selector) => page(s => document.querySelector(s).click(), selector);
const cgpa = () => text('#newCGPA');
const row = (code) => `#courseTable tr[data-code="${code}"]`;
const change = (code) => `#changes li[data-course="${code}"]`;
const changes = () => page(() => [...document.querySelectorAll('#changes li .code')].map(code => code.textContent));

const pick = (selector, letter) => page((s, l) => {
    const select = document.querySelector(s);
    select.value = l;
    select.dispatchEvent(new Event('input', { bubbles: true }));
}, selector, letter);

async function press(key, code, extra = {}) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, ...extra });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
}

/** Type into a field with real key presses, one character at a time. */
async function type(selector, characters) {
    await page(s => { document.activeElement.blur(); document.querySelector(s).focus(); }, selector);
    for (const character of characters) await send('Input.insertText', { text: character });
}

async function enter(selector, characters) {
    await type(selector, characters);
    await press('Enter', 13, { text: '\r' });
}

async function visit(width = 1280, height = 900) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    await page(() => { window.old = true; });
    await send('Page.navigate', { url });
    await until(() => !window.old && document.readyState === 'complete');
}

/** Open a sheet from its text, the way a remembered one opens. */
async function open(sheet = SHEET, width, height) {
    await visit(width, height);
    await page(lines => {
        const { gradeSheetInfo, courses } = GradeSheetUtils.parseGradeSheet(lines);
        localStorage.setItem('should-i-retake:sheet', JSON.stringify({
            typed: false, gradeSheetInfo, courses, originalCourses: courses, plans: [null, null], degree: ['BSc in Computer Science', '124']
        }));
    }, sheet);
    await visit(width, height);
}

async function openFile(file) {
    const { root } = await send('DOM.getDocument');
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#fileInput' });
    await send('DOM.setFileInputFiles', { nodeId, files: [file] });
    await until(() => !document.body.hasAttribute('aria-busy') && document.getElementById('messageText').textContent !== '');
}

before(async () => {
    if (skip) return;
    folder = await mkdtemp(path.join(tmpdir(), 'should-i-retake-'));
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
    server = createServer(async (request, response) => {
        const name = path.basename(new URL(request.url, 'http://localhost').pathname) || 'index.html';
        try {
            const body = await readFile(new URL(name, import.meta.url));
            response.writeHead(200, { 'Content-Type': types[path.extname(name)] ?? 'application/octet-stream' }).end(body);
        } catch {
            response.writeHead(404).end();
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}/`;

    chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${folder}/profile`,
        '--no-first-run', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank']);
    const port = await new Promise((resolve, reject) => {
        chrome.once('exit', () => reject(new Error('Chrome did not start')));
        chrome.stderr.on('data', data => {
            const match = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(data);
            if (match) resolve(match[1]);
        });
    });
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise(resolve => { socket.onopen = resolve; });
    socket.onmessage = ({ data }) => {
        const { id, result, error, method, params } = JSON.parse(data);
        if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description);
        const request = waiting.get(id);
        waiting.delete(id);
        if (error) request?.reject(new Error(error.message));
        else request?.resolve(result);
    };
    for (const domain of ['Page', 'Runtime', 'Network', 'DOM']) await send(`${domain}.enable`);
    await send('Network.setBlockedURLs', { urls: ['*googletagmanager.com*'] }); // tests are not visitors
    await send('Network.setBypassServiceWorker', { bypass: true });
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
});

beforeEach(() => { errors.length = 0; });

after(async () => {
    if (!chrome) return;
    const closed = new Promise(resolve => chrome.once('exit', resolve));
    send('Browser.close').catch(() => {});
    await closed;
    server.close();
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});

/** A test that also fails on any error the page throws. */
const check = (name, run) => test(name, { skip }, async () => {
    await run();
    assert.deepStrictEqual(errors, []);
});

check('a changed grade moves the CGPA, and the crossed-out one puts it back', async () => {
    await open();
    assert.strictEqual(await cgpa(), '2.25');
    await pick(`${row('MAT120')} .letter-select`, 'A');
    assert.deepStrictEqual([await cgpa(), await text('#cgpaChange'), await text('#currentCGPA')], ['3.25', '+1.00', '2.25']);
    assert.deepStrictEqual([await text(`${row('MAT120')} .old-points`), await text(`${row('MAT120')} .old-letter`)], ['0.00', 'F']);
    await click(`${row('MAT120')} td.letter .undo-grade`);
    assert.strictEqual(await cgpa(), '2.25');
    assert.strictEqual(await page(() => document.getElementById('changes').hidden), true);
});

check('typed points move to the closest grade, and impossible ones are refused', async () => {
    await open();
    const points = `${row('CSE110')} .points-input`;
    await enter(points, '3.27');
    assert.deepStrictEqual([await value(points), await value(`${row('CSE110')} .letter-select`)], ['3.30', 'B+']);
    assert.match(await text('#messageText'), /3\.27 is not a BRACU grade/);
    const last = await cgpa();
    await enter(points, '9');
    assert.strictEqual(await page(s => document.querySelector(s).hidden, `${row('CSE110')} .points-error`), false);
    assert.strictEqual(await cgpa(), last);
});

check('a W counts for nothing until it is given a grade', async () => {
    await open();
    await pick(`${row('CSE111')} .letter-select`, 'A');
    assert.deepStrictEqual([await cgpa(), await value(`${row('CSE111')} .credits-input`)], ['2.60', '3.00']);
    await click(`${row('CSE111')} td.letter .undo-grade`);
    assert.deepStrictEqual([await cgpa(), await value(`${row('CSE111')} .credits-input`)], ['2.25', '0.00']);
    await pick(`${row('CSE111')} .letter-select`, 'F'); // the same points as the W
    await click(`${row('CSE110')} .remove-btn`);
    await click('#undoBtn'); // draws the sheet again
    await click(`${row('CSE111')} td.letter .undo-grade`);
    assert.deepStrictEqual([await cgpa(), await value(`${row('CSE111')} .letter-select`)], ['2.25', 'W']);
    await open('SEMESTER: SPRING 2024\nCSE111 PROGRAMMING LANGUAGE II 3.00 W 0.00');
    assert.strictEqual(await page(() => document.getElementById('standing').hidden), true); // no word about probation
});

check('the list of changes edits the sheet without stealing the field being typed in', async () => {
    await open();
    await pick(`${row('CSE110')} .letter-select`, 'A');
    await click('#changes summary');
    const points = `${change('CSE110')} .points-input`;
    await type(points, '3'); // the grade on the sheet, on the way to 3.7
    assert.deepStrictEqual(await changes(), ['CSE110']);
    await enter(points, '3.7');
    assert.strictEqual(await value(`${row('CSE110')} .points-input`), '3.70');
    await enter(points, '3');
    await until(() => document.getElementById('changes').hidden);

    const order = () => page(() => [...document.querySelectorAll('#courseTable tr[data-code]')].map(tr => tr.dataset.code).join());
    const before = await order();
    await click(`${row('MAT120')} .remove-btn`);
    assert.strictEqual(await text(`${change('MAT120')} .state`), 'Removed');
    await click(`${change('MAT120')} button`);
    assert.strictEqual(await order(), before);
});

check('courses can be added once, tried as a retake, and reset', async () => {
    await open();
    const add = (code) => page(c => {
        const form = document.getElementById('addCourseForm');
        form.elements.code.value = c;
        form.requestSubmit();
    }, code);
    await add('cse 220');
    await add('CSE220');
    assert.strictEqual(await text('#totalCourses'), '6');
    assert.strictEqual(await text('#retakeList .code'), 'MAT120');
    await click('#retakeList button');
    assert.strictEqual(await value(`${row('MAT120')} .points-input`), '3.30');
    await click('#resetBtn');
    assert.deepStrictEqual(await changes(), ['CSE220']); // added courses are kept
});

check('a course removed and added again is never counted twice', async () => {
    for (const button of ['#resetBtn', `${change('MAT120')} button`]) {
        await open();
        await click(`${row('MAT120')} .remove-btn`);
        await page(() => {
            const form = document.getElementById('addCourseForm');
            form.elements.code.value = 'MAT120';
            form.requestSubmit();
        });
        await click(button);
        assert.deepStrictEqual([await cgpa(), await text('#totalCourses'), await changes()], ['2.25', '5', []], button);
    }
});

check('a target, this semester and two plans', async () => {
    await open();
    await click('#targetForm summary');
    await enter('[name="target"]', '3');
    await enter('[name="semesterCredits"]', '12');
    // 12 credits at 2.25 and 12 more: 3.74 is the least that prints as 3.00
    assert.match(await text('#semesterResult'), /semester GPA of 3\.74 /);
    await pick(`${row('MAT120')} .letter-select`, 'A');
    await click('[data-save="0"]');
    await click('#resetBtn');
    await click('[data-save="1"]');
    assert.deepStrictEqual(await page(() => [...document.querySelectorAll('#planCgpa td')].map(cell => cell.textContent)), ['3.25', '2.25']);
    await click('[data-open="0"]');
    assert.strictEqual(await cgpa(), '3.25');
});

check('the chart compares with the original only after a change', async () => {
    await open();
    const lines = () => page(() => ['trendLine', 'trendBefore'].map(id => document.getElementById(id).getAttribute('points').split(' ').filter(Boolean).length));
    assert.deepStrictEqual(await lines(), [2, 0]);
    await pick(`${row('MAT120')} .letter-select`, 'A');
    assert.deepStrictEqual(await lines(), [2, 2]);
    assert.match(await text('#trendReadout'), /^3\.25 after SUMMER 2024, originally 2\.25/);
});

check('everything but the grades starts folded, and the links open it', async () => {
    const folds = () => page(() => [...document.querySelectorAll('.fold')].map(fold => Number(fold.open)).join(''));
    await open(SHEET, 390, 780);
    assert.strictEqual(await folds(), '0000000');
    for (const [link, id] of [[1, 'retakes'], [2, 'targetForm'], [3, 'sheet'], [4, 'compare']]) {
        await click(`#jump a:nth-child(${link})`);
        await until(name => document.querySelector('#jump [aria-current="true"]')?.hash === `#${name}`, id);
        const hidden = await page(name => document.getElementById(name).querySelector('.fold:not([open])') !== null, id);
        assert.strictEqual(hidden, false, id);
    }
    await open(SHEET, 1280, 900);
    assert.strictEqual(await folds(), '0000000');
    await click('#compare summary');
    await pick(`${row('MAT120')} .letter-select`, 'A');
    assert.strictEqual(await folds(), '0000010'); // editing leaves them as they are
});

check('the Compare tab is marked even where the page ends early', async () => {
    const current = () => page(() => document.querySelector('#jump [aria-current="true"]')?.hash);
    await open(SHEET, 430, 932);
    assert.strictEqual(await current(), undefined);
    await click('#jump a:nth-child(4)');
    await until(() => document.querySelector('#jump [aria-current="true"]')?.hash === '#compare');
    await click('#jump a:nth-child(3)');
    await until(() => document.querySelector('#jump [aria-current="true"]')?.hash === '#sheet');
});

check('nothing is wider than the screen', async () => {
    for (const width of [280, 320, 390, 768, 1024, 1920]) {
        await open(SHEET, width, 800);
        await pick(`${row('MAT120')} .letter-select`, 'A');
        await page(() => document.querySelectorAll('.fold').forEach(fold => { fold.open = true; }));
        assert.ok(await page(() => document.documentElement.scrollWidth <= innerWidth), `${width}px`);
    }
});

check('no box covers a course code, even with large text on a small phone', async () => {
    for (const width of [240, 272, 280, 360]) { // 240px is as narrow as 360px with text at 150%
        await open(SHEET, width, 800);
        const covered = await page(() => [...document.querySelectorAll('#courseTable tr[data-code]')].filter(tr => {
            const range = document.createRange();
            range.selectNodeContents(tr.querySelector('.code'));
            const code = range.getBoundingClientRect();
            const box = tr.querySelector('.credits-input').getBoundingClientRect();
            return code.right > box.left && code.bottom > box.top && code.top < box.bottom;
        }).length);
        assert.strictEqual(covered, 0, `${width}px`);
    }
});

check('the page fills the screen, with the footer at the bottom', async () => {
    for (const [width, height] of [[390, 1600], [1920, 1000]]) {
        await visit();
        await page(() => localStorage.clear());
        await visit(width, height);
        const { body, footer } = await page(() => ({
            body: document.body.getBoundingClientRect().height,
            footer: document.querySelector('.site-footer').getBoundingClientRect().bottom
        }));
        assert.deepStrictEqual([body, footer], [height, height]);
    }
});

check('typed courses, and a sheet with nothing left on it', async () => {
    await visit();
    await page(() => localStorage.clear());
    await visit();
    await click('#typeBtn');
    await page(() => {
        const form = document.getElementById('addCourseForm');
        form.elements.code.value = 'CSE110';
        form.requestSubmit();
    });
    assert.deepStrictEqual([await cgpa(), await text('#currentCGPA')], ['4.00', '4.00']);
    await click(`${row('CSE110')} .remove-btn`);
    assert.strictEqual(await cgpa(), '0.00');
    assert.doesNotMatch(await page(() => document.body.innerText), /NaN|undefined|Infinity/);
    await click('#undoBtn');
    assert.strictEqual(await cgpa(), '4.00');
    await click('#rememberBtn'); // so leaving the page does not ask
});

check('its own PDF and Excel files open again with the same result', async () => {
    await open();
    await pick(`${row('MAT120')} .letter-select`, 'B');
    const result = async () => [await cgpa(), await text('#totalCredits'), await text('#earnedCredits')];
    const expected = await result();
    for (const [button, extension] of [['#exportPdfBtn', '.pdf'], ['#exportExcelBtn', '.xlsx']]) {
        await open();
        await pick(`${row('MAT120')} .letter-select`, 'B');
        await click(button);
        await until(() => !document.body.hasAttribute('aria-busy'));
        let file;
        for (let i = 0; i < 100 && !file; i++) {
            file = (await readdir(folder)).find(name => name.endsWith(extension));
            await sleep(50);
        }
        assert.ok(file, await text('#messageText'));
        await page(() => localStorage.clear());
        await visit();
        await openFile(path.join(folder, file));
        assert.deepStrictEqual(await result(), expected, extension);
    }
});

check('a damaged file is explained and leaves the open sheet alone', async () => {
    await open();
    const file = path.join(folder, 'damaged.pdf');
    await writeFile(file, 'not a PDF');
    await page(() => { document.getElementById('messageText').textContent = ''; });
    await openFile(file);
    assert.match(await text('#messageText'), /could not be opened/);
    assert.strictEqual(await cgpa(), '2.25');
});

check('analytics waits until the page has loaded', async () => {
    const html = await readFile(new URL('index.html', import.meta.url), 'utf8');
    assert.doesNotMatch(html, /<script[^>]+googletagmanager/);
    await visit();
    assert.strictEqual(await page(() => document.querySelectorAll('script[src*="googletagmanager"]').length), 1);
    assert.deepStrictEqual(await page(() => dataLayer.slice(0, 2).map(([command]) => command)), ['js', 'config']);
});
