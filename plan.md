# Review and improvement plan

Review of the whole codebase at commit `5de4d11`, on branch `redesign-and-fixes`, with a second round of features and checks.
"Reproduced" means the fault was triggered in Chrome, not only read in the code.

## Bugs

All fixed on this branch.

### Wrong results

| # | Problem | Cause |
| --- | --- | --- |
| 1 | An F course raised to a pass was still left out of earned credits and kept its (F) tag. Reproduced. | `isFailed` was set once and never updated |
| 2 | Edit a grade, then delete a course within 0.8 s, and the edit landed on a different course. Reproduced. | The delayed update remembered a row number, and the rows had shifted |
| 3 | A CGPA of exactly 2.30 was shown as 2.29. Reproduced. | Floating point error in the hand-written rounding |
| 4 | An Excel file with no header row lost its first course. Reproduced. | The first data row was treated as a header |
| 5 | The fallback PDF parser stopped after one course. | Stray `break` |
| 6 | Courses with words like "Page " in the title were skipped. | Skip list was applied to course rows |
| 7 | A retaken course could appear under the wrong semester in the exported PDF. | Title and semester always came from the last attempt, even when another attempt was kept |
| 8 | Exported PDF counted F courses as earned credits and printed prep courses passed with P as F. | Earned and attempted were the same number; letters were always recomputed |
| 9 | A withdrawn course (W) or incomplete (I) was counted as a 3 credit F. | Only the zeros were checked, not the letter |
| 24 | A repeated course (RP) counted the best grade. BRACU's current policy counts the latest, so some CGPAs were shown too high. | One rule was used for both RT and RP |

### Broken behaviour

| # | Problem | Cause |
| --- | --- | --- |
| 10 | Type an invalid grade, then Delete or Reset: the page stopped working until reload. Reproduced. | Writing `--` into the cards deleted the elements inside them |
| 11 | Dropping an Excel file was refused although the page said it was supported. | The drop handler accepted only PDF |
| 12 | Choosing the same file twice did nothing. `.PDF` and `.XLSX` in capitals could be refused. | Input never cleared; case-sensitive check |
| 13 | A failed library download blocked PDF export until reload. | The failed attempt was remembered |
| 14 | A bad file hid the grade sheet already open. | Results were cleared before parsing |
| 15 | One invalid grade locked every other field. | Deliberate, but confusing. The error now shows on that row only |
| 16 | An old error's timer could hide a newer error, and messages appeared below the fold. | One timer per message, placed at the end of the page |
| 17 | The 404 page never showed "Page Not Found", and lost its styles at nested addresses. Reproduced. | Class name clash with a hidden element; relative paths |
| 18 | Results, FAQ link and errors all sat inside the upload card. Reproduced. | Mismatched `div`, `section` and `main` tags |
| 19 | The BRACU logo was stretched in exported PDFs. | A 1200 x 1101 image drawn as a square |

### Security

| # | Problem | Fix |
| --- | --- | --- |
| 20 | Text from an Excel file was inserted into the page as HTML. | Codes are validated and written as text |
| 21 | pdf.js 3.11 can run scripts from a crafted PDF (CVE-2024-4367). | Updated to 6.5.438 |
| 22 | SheetJS 0.18.5 has known holes (CVE-2023-30533, CVE-2024-22363). | Updated to 0.20.3, from SheetJS's own CDN because cdnjs has no fixed version |
| 23 | CDN scripts were loaded without an integrity check. | Hashes added. The pdf.js worker cannot have one |
| 25 | jsPDF 2.5.1 has 12 published advisories. Most need features this site does not use. | Updated to 4.2.1, with autoTable 5.0.9 |

## Speed

| Before | Now |
| --- | --- |
| Page stayed hidden behind a spinner until the libraries arrived, or 2 s passed | No spinner, the page shows at once |
| About 510 KB of PDF and Excel libraries on every visit | Loaded only when a file is opened or exported |
| 1,300+ lines of CSS in two files, much of it unused | One file, about 9 KB |
| Font from Google, up to 5 weights | One 30 KB font file on the same site |
| 96 KB logo | 11 KB |

## Look and accessibility

The old page was a stock dark theme: gradient buttons, glowing cards, emoji icons, everything centred and lifting on hover.
The new one is built on the thing students bring to it, the BRACU grade sheet.

- White sheet on carbon-copy pink, courses grouped by semester in grey bands as on the real sheet.
- Your changes appear in pen blue, with the old letter struck out.
- The new CGPA stays in view while you edit, on phones too.
- Course titles are shown. Phones no longer need sideways scrolling.
- Dark mode follows the device.
- Fields have labels, focus is visible, messages are announced to screen readers.
- Both download formats are plain buttons instead of a menu.

## Clean-up

- Removed a made-up usage count (909) from the data given to search engines, and FAQ answers there that were not on the page.
- Removed keyword lists and meta tags that search engines ignore, plus Internet Explorer tile files.
- Excel export now keeps titles, letters and semesters, so reopening it restores the sheet as the FAQ promises.
- Added tests: `node --test`.

## Features added

- **Best courses to retake.** Ranks courses by how much each would raise the CGPA for an expected grade. "Try" puts that grade on the sheet.
- **Reach a target.** The average needed over the credits left, or the best possible CGPA if the target is out of reach.
- **Editable credits.** Corrects the current CGPA as well. Credits assumed for an F are marked "Assumed".
- **Undo** for a removed course.
- **Start without a file** by typing courses in. The page warns before typed courses are lost.
- **Preview image** for shared links.
- **Tests run on GitHub** for every push and pull request.
- **Analytics:** removed `storage: 'none'`, which is not in Google's documented settings. The rest is unchanged.

## Retake policy used

BRACU's website blocks automated reading, so this comes from search engine text of its
[policies page](https://www.bracu.ac.bd/academics/policies-and-procedures). Please open it once and confirm.

- An F can be retaken twice. The best grade counts.
- A course can be repeated once to improve the grade. The latest grade counts, with no cap.
- A W does not affect the CGPA.

An [older clarification](https://www.bracu.ac.bd/clarification-retake-and-repeat-examination-and-probation) capped repeats at B+ and allowed them only at B- or below.
The rule lives in `pickAttempts` in `gradesheet-utils.js`.

## Checked with a real grade sheet

One real BRACU sheet (3 pages, 42 courses, wrapped titles, an F and its RT retake) reads correctly, and the calculated CGPA matches the printed one.
That confirms a retaken F leaves the CGPA, and that BRACU rounds rather than cuts off. It also led to three improvements:

- A+ is kept. It used to show as A.
- The credits of an F come from the semester's "Credits Attempted" when it is the only F there, so there is no guess.
- If the calculated CGPA differs from the printed one, the page says so.

## Corner cases, third round

Found by an independent code review, by hand, and by trying odd input in a browser. All fixed, and covered by tests or browser checks.

**Reading files**
- A number in a title ("WEB 2.0 SYSTEMS") was read as the credits. A title wrapped onto a line with a digit was lost.
- After two F attempts, an unmarked pass could be ignored.
- The word RT or RP inside a title marked the course as retaken.
- Excel codes like "CSE-110" or "CSE110 (RP)" were dropped silently. They are read now, and rows that cannot be used are counted in the message.
- Excel files with the table on a later worksheet or far down the sheet were refused.
- Credits set to 0 came back as 3 after an Excel round trip, and an A edited to 0 points stayed an A.
- Credits for an F are taken from the semester total only if that total matches the courses read.
- A blocked download was reported as a damaged file.

**On the page**
- Typing courses while a file was loading lost them. Changes made after an Excel download were not protected by the "leave page" warning, which also did not work in older Chrome.
- "Reset grades" deleted added courses. It now resets grades only.
- The "already on the sheet" error stayed after the duplicate was removed.
- The "Your sheet says" note stayed after the credits were corrected.
- The target planner could contradict itself through rounding, and named a letter that was too low.
- Keyboard focus could hide under the CGPA bar on phones. The new CGPA is now announced to screen readers.
- Long file names ran out of the message box, and text could not be dragged into a field.

## Still open

1. **Try a sheet with an RP course, a W, and two F courses in one semester.** The real sheet had none of these.
2. The tutorial video was made for the old design and may need a new recording.
3. `robots.txt` in a project folder is ignored by search engines, which only read it at the domain root.
