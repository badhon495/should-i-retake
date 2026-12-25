<div align="center">

<img src="favicon.svg" alt="" width="96" height="96">

# Should I Retake?

![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)

A CGPA and retake calculator for BRAC University students. Open your grade sheet, try a better grade in any course, and see what your CGPA becomes.

[Open the calculator](https://badhon495.github.io/should-i-retake/)

<img src="screenshots/grades.png" alt="A grade sheet with a grade changed from F to B+, showing a new CGPA of 3.02 instead of 2.62" width="800">

</div>

## Features

- Reads your BRACU grade sheet (PDF), or lets you type your courses in
- The CGPA updates as you change, add or remove courses, and any change can be undone
- Ranks the best courses to retake by how much each one adds to your CGPA
- Tells you the average you need for a target CGPA, over your whole degree or just this semester
- Knows the credits of each BRACU degree, and shows how many you have left
- Compares two plans, and charts your CGPA by semester
- Follows BRACU's rules: the latest grade counts for a repeat, and the best one after an F
- Downloads the result as an unofficial PDF grade sheet, or an Excel file you can open here again
- Works on phones and computers, in light and dark mode, and offline after the first visit
- Private: your grade sheet is read in your browser and never uploaded

No grade sheet? The [simple version](https://badhon495.github.io/bracu-cgpa-calculator/) only needs your current CGPA and credits.

## Screenshots

<div align="center">

<img src="screenshots/retakes.png" alt="The best courses to retake, next to the average needed for a target CGPA" width="800">

<img src="screenshots/plans.png" alt="Two saved plans side by side, above a chart of the original and new CGPA" width="800">

<img src="screenshots/phone.png" alt="The new CGPA on a phone, above closed rows for each tool" width="300">
<img src="screenshots/phone-grades.png" alt="The grade sheet on a phone" width="300">

The student in these pictures is made up.

</div>

## Project Structure

```
should-i-retake/
├── index.html                 # The calculator
├── faq.html                   # Questions and answers
├── 404.html                   # Page not found
├── styles.css                 # Styles
├── script.js                  # What you see and click
├── gradesheet-utils.js        # Reads the grade sheet and does the maths
├── gradesheet-pdf.js          # Draws the PDF you download
├── sw.js                      # Offline support
├── gradesheet-utils.test.js   # Tests for the maths
├── seo.test.js                # Tests for the data search engines and shared links use
├── browser.test.mjs           # Tests that use the site in Chrome
├── llms.txt                   # Summary for AI assistants
├── _config.yml                # Files that GitHub Pages leaves out
├── archivo.woff2              # Archivo font (SIL Open Font License)
└── screenshots/               # Pictures for this page
```

## Getting Started

```bash
git clone https://github.com/badhon495/should-i-retake.git
cd should-i-retake
python3 -m http.server 8000
```

Open <http://localhost:8000> in a browser. There is nothing to build or install. On Windows, the command may be `python` instead of `python3`.

You need internet the first time you open or download a file, because the PDF and Excel libraries are loaded then.

Run the tests with `node --test`. They need Node.js 22 or newer, and skip the browser part if Chrome is not installed.

If you publish your own copy, replace the Google Analytics ID in `index.html` with yours, or remove it.

## How to Use

1. Choose your grade sheet, or select "Type your courses in".
2. Check the courses. An F is printed with 0 credits, so correct any credits marked "Assumed" that are wrong.
3. Change the grade of any course you might retake, and read your new CGPA.
4. Open "Best courses to retake" to see which ones help most.
5. To aim for a CGPA, enter it under "Reach a target". It shows the average you need.
6. Download the result as a PDF or Excel file.

Check the [BRACU policies](https://www.bracu.ac.bd/academics/policies-and-procedures) before you register for a retake. This is not an official BRAC University site.

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request. For major changes, please open an issue first to discuss what you would like to change. Issues are public, so do not attach your grade sheet.

## License

This project is open source and available under the [MIT License](LICENSE).

---

<div align="center">
  <p>⭐ Star this repo if you found it helpful!</p>
</div>
