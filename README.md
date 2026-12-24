# Should I Retake?

A CGPA and retake calculator for BRAC University students. Open your grade sheet, change any grade, and see your new CGPA. It also ranks which retakes would help most and works out the average you need for a target CGPA. The grade sheet is read in your browser and never uploaded.

Live site: https://badhon495.github.io/should-i-retake/

> **This branch is the deployed site.** It contains the owner's Google Analytics ID and other personal configuration. Do not deploy a copy of it as is.

## Run it locally

There is no build step. Serve the folder with any static server:

```sh
python3 -m http.server
```

Opening `index.html` directly works too, except that exported PDFs have no logo.

## Test

```sh
node --test
```

## Files

| File | Purpose |
| --- | --- |
| `gradesheet-utils.js` | Parsing, CGPA and grouping. No page access, so it can be tested in Node |
| `gradesheet-pdf.js` | Loads CDN libraries on demand and draws the exported PDF |
| `script.js` | The page itself |
| `styles.css` | Styles for all pages |

pdf.js, SheetJS and jsPDF are downloaded from their CDNs only when a file is opened or exported. The font is [Archivo](https://github.com/Omnibus-Type/Archivo) (see `archivo-OFL.txt`).

## License

MIT, see [LICENSE](LICENSE). Issues and pull requests are welcome.
