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

- White sheet on pale blue, with headings in the blue of the BRAC University logo, the same colours as the BRACU CGPA Calculator, courses grouped by semester in grey bands as on the real sheet.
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
- Added tests: `node --test`. They include a set that uses the site in Chrome.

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

## Features added in the fourth round

- Grades can be given as a letter or as points, on the sheet and when adding a course. Each updates the other.
- The target section shows how each extra retake lowers the average needed, or how many retakes are enough without new courses.
- The target starts at the next tenth above the current CGPA.
- Courses can be added to a semester, including future ones. Each semester heading shows its GPA and the CGPA after it.
- A chart of the CGPA by semester. Once a grade changes, a dashed line shows the original CGPA beside it.
- "Remember on this device" keeps the sheet in the browser. It is off until chosen, and "Forget this sheet" removes it.
- Three retakes are listed at first, so the sheet is higher on phones.
- A link to report a problem on GitHub.
- The site opens without internet after the first visit (`sw.js`). Reading or exporting a file offline works once that library has been used online.

## Checked against the BRACU policy, December 2026

Source: https://www.bracu.ac.bd/academics/policies-and-procedures, read through search results because the site refuses automated visits.

- D- (0.70) was missing from the scale and showed as D. A+ can be chosen too.
- A passed course can be repeated once, within two semesters of first taking it. Courses past that are listed last with the reason, and left out of the target plan. The next semester is taken as the one after the last on the sheet.
- No change needed: the latest grade counts for a repeat, the best one after an F, and there is no cap on a repeat.
- Older BRACU documents disagree (a B+ cap, or the higher grade counting). Worth one question to the Registrar.

## Degree credits, honours and comparing plans

- The program on the sheet sets the degree credits (`PROGRAMS` in `gradesheet-utils.js`). Both can be changed. Credits left is the total minus the credits earned.
- Totals come from BRACU's program pages and admissions FAQ, read through search results. Architecture is 207 on the current curriculum page and 201 or 204 in older brochures. MA in TESOL is 39 or 45, depending on the first degree. The MPH total is from an older page.
- Credits left now include failed courses. Taking one again replaces its F, so the target planner no longer counts its credits twice.
- Honours lines are 3.50, 3.65 and 3.80. The probation line is 2.00, for students enrolled from Summer 2022.
- Two plans can be saved and compared.

## Accessibility and visual audit

Checked with axe (WCAG 2.2 A and AA) in every page state, light and dark, with a keyboard walk through all controls, at 15 widths from 280 to 2560 px, with wide text spacing, and in print.

- Below 300 px the course codes were hidden behind the credits and the CGPA bar was too wide.
- Around 960 px the retake list was squeezed. It now takes two columns only when its own space allows.
- Printing left out nothing: buttons, forms and the message printed too. Now only the results print.
- Long degree names were cut mid-letter, and the hint text was faint in dark mode.
- Links used as buttons are 44 px tall. The menu wraps with large text. The chart dot stays visible in high contrast mode.

## Average needed this semester

Enter the credits of the new courses, and the target form shows the semester GPA needed for the target, or the best CGPA possible. New courses do not replace an F, so an F stays in the count until its grade is changed on the sheet.

## Phones

Most visitors use a phone, so below 960 px:

- Everything except the grades is folded into one row each, opened with an arrow or from the bottom bar. Computers now start the same way, so a new visitor sees only the CGPA and the grades.
- Links to Retakes, Target, Grades and Compare stay at the bottom of the screen. They add nothing to the Back button.
- The CGPA bar is shorter, and the column headings of the sheet stay under it.
- Each course title has its own line, so words no longer break in the middle.
- Buttons and forms use an even two-column grid, and the header fits on one line from 360 px.
- Tapping a number selects it, so a new one can be typed straight over it.
- A PDF or Excel file without its extension opens if the phone reports its type.
- The second half of the PDF reader now loads while the file dialog is open.
- On a weak signal, the kept copy of each file is used after 3 seconds.
- Google Analytics (186 KB, more than twice the size of the site) starts only after the page has loaded.

## Corner cases

Every feature was tried with odd input: 20,000 random grade sheets checked against separately written rules, damaged and mislabelled files, an emptied sheet, and round trips through the exported files.

- A W, I or P with credits printed counted as an F in the CGPA, hid an earlier pass, and was offered as a retake. Now none of them counts, and a P still earns its credits.
- Giving a W or I a grade changed nothing, because it has no credits. It now gets assumed credits, which can be corrected.
- An F could not be picked for a W, I or P.
- A spreadsheet that starts with the newest semester kept the older grade of a repeated course.
- "Fall 2024" and "FALL 2024" in a spreadsheet became two semesters.
- A long name ran over the program name in the exported PDF.
- A course removed and added again was counted twice after a reset, and its arrow did not bring the old grade back.
- A spreadsheet with a lowercase "w" counted it as an F, and "3,70" was read as 3.00.
- Shared links with `?fbclid=` added a new offline copy of the page at every visit.

A second real sheet, with retakes, repeats and F grades, showed three more. Its CGPA and credits match what BRACU printed.

- BRACU marks replaced attempts with NT, and the site ignored the mark. Repeats taken under the older rule, where the best grade counted, could be read wrongly. The mark now decides, and without one the latest grade counts, even an F.
- A P printed with grade points was shown as a letter grade.
- Codes other than P, W and I, such as AU for an audited course, were shown as an F and could count as one. Any code that is not a grade is now shown as printed and left out of the CGPA.
- A retaken course was listed in the place of its first attempt.

A last round tried every code, every mark and every order of up to three attempts, and large text. It showed two more.

- A W given an F lost its W from the list once the sheet was drawn again, and putting it back left the grade empty.
- With large text on a phone, the credits box covered the course code. The code now gets a line of its own. At 200% the page is still a little wider than a phone.

Three browsers then made about 10,000 random edits, additions, removals, resets and plan changes. After each one the CGPA matched a separate calculation.

## Undo, changes and opening inside other apps

- The crossed-out grade is a button that puts that one course back.
- A list near the top holds every changed course with its credits, points and grade, so it can be changed again there. The arrow puts it back, removes an added course, or returns a removed one.
- The compare table hides its empty rows until a plan is saved.
- Inside Messenger, Facebook and similar apps, the first page offers to open the site in Chrome. The Chrome link has not been tried in a real app yet.
- The footer says the site is not official.

## Points between two grades

Typed points move to the closest BRACU grade when the box is left, and a message says so: 3.27 becomes 3.30 and 3.14 becomes 3.00. Exactly in the middle, the lower grade is used. Points printed on the sheet stay as they are.

## Obsolete code removed

BRACU gives grade sheets only as PDF, so the only Excel file the site reads is its own. The old and new versions gave the same page text, screenshots, PDF and Excel file, and the same result for 4,000 made-up sheets.

- Excel: guessing columns without a header, looking for the header further down, several sheets in one file, codes such as "CSE110 (RP)", and `.xls`. An edited copy of the site's own file still opens, with lowercase grades, decimal commas or sorted rows. So does a file from the older site.
- A repeat rule for sheets without marks, which BRACU's sheets always have.
- A second way of adding up semester totals, and settings for the PDF that never changed.
- Defaults for saved sheets from before plans were added. That version was never published.
- Social media tags on the 404 page.

## Still open

1. **Try a sheet with a W, and one with two F courses in the same semester.** No real sheet so far had these.
2. The GPA and CGPA beside each semester, and the chart, count a retaken course only in the semester of the kept grade. BRACU prints what the CGPA was at the time, so earlier semesters can differ. The latest CGPA is the same.
3. The tutorial video was made for the old design and may need a new recording.
4. `robots.txt` in a project folder is ignored by search engines, which only read it at the domain root.
