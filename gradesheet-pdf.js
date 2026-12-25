(function () {
    'use strict';

    const CDN = 'https://cdn.jsdelivr.net/npm';
    const JSPDF = [`${CDN}/jspdf@4.2.1/dist/jspdf.umd.min.js`, 'sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3'];
    const AUTOTABLE = [`${CDN}/jspdf-autotable@5.0.9/dist/jspdf.plugin.autotable.min.js`, 'sha384-A77YsHWitrPuAj8E0AuB033EXzymUxIajnWKPzrrzqFoYYSCEpFennDUjMG2R1L3'];

    const scripts = new Map();

    /** Load a CDN script once. A failed load is forgotten so the next call retries. */
    function loadScript(url, integrity) {
        if (!scripts.has(url)) {
            scripts.set(url, new Promise((resolve, reject) => {
                const script = document.createElement('script');
                if (url.endsWith('.mjs')) script.type = 'module';
                script.src = url;
                script.integrity = integrity;
                script.crossOrigin = 'anonymous';
                script.onload = () => resolve();
                script.onerror = () => {
                    scripts.delete(url);
                    script.remove();
                    reject(new Error(`Failed to load ${url}`));
                };
                document.head.appendChild(script);
            }));
        }
        return scripts.get(url);
    }

    async function loadPdfLibraries() {
        await loadScript(...JSPDF);
        await loadScript(...AUTOTABLE); // plugin: needs jsPDF to exist first
    }

    /** The logo file's bytes, or null: the PDF is still useful without it. */
    async function loadLogo() {
        try {
            const response = await fetch('brac_logo.png');
            return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
        } catch {
            return null;
        }
    }

    const L = {
        pageFormat: 'a4',
        marginLR: 12,
        marginBottom: 14,
        colWidths: [24, 38, 26, 34, 26, 16, 22],
        grayFill: [211, 211, 211],
        headFill: [255, 255, 255],
        headText: [0, 0, 0],
        headBorderWidth: 0.4,
        fontBody: 9,
        fontHead: 9,
        watermarkFontSize: 110,
        watermarkOpacity: 0.13,
        watermarkAngle: 55
    };

    const MM_PER_PT = 0.352778;

    const f2 = (n) => n.toFixed(2);

    // Rendered on an offscreen canvas rather than drawn as rotated jsPDF text:
    // jsPDF's align:'center' + angle combination does not reliably center a
    // rotated string on its anchor point, so a large watermark could still
    // run off the page edges no matter how the font size was scaled. Here we
    // rasterize into a canvas sized exactly to the available page area, so
    // the resulting image is guaranteed (by construction) to fit and center
    // when placed with addImage.
    function createWatermarkImage(maxWidthMm, maxHeightMm) {
        const text = 'UNOFFICIAL';
        const PX_PER_MM = 8; // ~200dpi, sharp enough for a faint background watermark
        const canvasW = Math.round(maxWidthMm * PX_PER_MM);
        const canvasH = Math.round(maxHeightMm * PX_PER_MM);
        const canvas = document.createElement('canvas');
        canvas.width = canvasW;
        canvas.height = canvasH;
        const ctx = canvas.getContext('2d');

        const angleRad = L.watermarkAngle * Math.PI / 180;
        const cos = Math.abs(Math.cos(angleRad));
        const sin = Math.abs(Math.sin(angleRad));

        let fontSizePx = L.watermarkFontSize * MM_PER_PT * PX_PER_MM;
        ctx.font = `bold ${fontSizePx}px Arial, Helvetica, sans-serif`;
        const textWidthPx = ctx.measureText(text).width;
        const textHeightPx = fontSizePx;

        const bboxW = textWidthPx * cos + textHeightPx * sin;
        const bboxH = textWidthPx * sin + textHeightPx * cos;
        const fitScale = Math.min(1, canvasW / bboxW, canvasH / bboxH);
        fontSizePx *= fitScale;

        ctx.font = `bold ${fontSizePx}px Arial, Helvetica, sans-serif`;
        ctx.fillStyle = `rgba(120, 120, 120, ${L.watermarkOpacity})`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.translate(canvasW / 2, canvasH / 2);
        ctx.rotate(-angleRad);
        ctx.fillText(text, 0, 0);

        return canvas.toDataURL('image/png');
    }

    async function download({ student, semesters }, fileName) {
        const [logo] = await Promise.all([loadLogo(), loadPdfLibraries()]);
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ unit: 'mm', format: L.pageFormat, compress: true });
        const pageW = doc.internal.pageSize.getWidth();
        const pageH = doc.internal.pageSize.getHeight();
        const totalPagesExp = '{total_pages_count_string}';

        const centerX = pageW / 2;
        const rightX = centerX - 2;

        // A long program name wraps, and pushes the table down so the two never meet.
        doc.setFont('helvetica', 'bolditalic');
        doc.setFontSize(10.5);
        const program = doc.splitTextToSize(`PROGRAM: ${student.program}`, pageW - rightX - L.marginLR);
        const headerHeight = 62.5 + (program.length - 1) * 10.5 * 1.15 * MM_PER_PT;

        const body = [];
        semesters.forEach((sem) => {
            body.push([{
                content: `SEMESTER:    ${sem.name}`,
                colSpan: 7,
                styles: { fillColor: L.grayFill, fontStyle: 'bolditalic' }
            }]);

            sem.courses.forEach((c) => {
                body.push([
                    { content: c.code, styles: { halign: 'left' } },
                    { content: c.title, colSpan: 3, styles: { halign: 'left' } },
                    { content: f2(c.credits), styles: { halign: 'center' } },
                    // Grades are 1 or 2 characters (A, B+, A-, ...); centering
                    // the raw string makes single-letter grades drift from the
                    // ones with a +/- suffix. Padding to a common width keeps
                    // the base letter lined up across rows.
                    { content: c.grade.padEnd(2, ' '), styles: { halign: 'center' } },
                    { content: f2(c.points), styles: { halign: 'center' } }
                ]);
            });

            const s = sem.summary;
            // `border` adds a full-width black rule flush against this row -
            // 'top' before the SEMESTER row, 'bottom' after the CUMULATIVE
            // row - using the same lineWidth/lineColor convention as the
            // column-header row above.
            const summaryRow = (label, attempted, earned, gpaLabel, gpaValue, border) => {
                const borderStyles = border ? { lineWidth: { [border]: L.headBorderWidth }, lineColor: [0, 0, 0] } : {};
                return [
                    { content: label, styles: { fillColor: L.grayFill, ...borderStyles } },
                    { content: 'Credits Attempted', styles: { fillColor: L.grayFill, ...borderStyles } },
                    { content: f2(attempted), styles: { fillColor: L.grayFill, halign: 'left', ...borderStyles } },
                    { content: 'Credits Earned', styles: { fillColor: L.grayFill, ...borderStyles } },
                    { content: f2(earned), styles: { fillColor: L.grayFill, halign: 'center', ...borderStyles } },
                    { content: gpaLabel, styles: { fillColor: L.grayFill, halign: 'center', ...borderStyles } },
                    { content: f2(gpaValue), styles: { fillColor: L.grayFill, halign: 'center', ...borderStyles } }
                ];
            };
            body.push(summaryRow('SEMESTER', s.semAttempted, s.semEarned, 'GPA', s.gpa, 'top'));
            body.push(summaryRow('CUMULATIVE', s.cumAttempted, s.cumEarned, 'CGPA', s.cgpa, 'bottom'));
        });

        let headerBottomY = 0;
        // Deferred rather than drawn immediately: if drawn while the table is
        // still rendering, the very next row (e.g. the next SEMESTER: band,
        // same gray fill as CUMULATIVE) paints its own background right after
        // and partially covers/mutes the line just drawn. Recording {page, y}
        // here and drawing every line only once the whole table is finished
        // (same timing as the watermark below) guarantees both the pre-
        // SEMESTER and post-CUMULATIVE rules are laid down at the same stage,
        // so nothing painted afterward can mute one and not the other.
        const summaryBorders = [];

        function drawHeader(pageNumber) {
            if (logo) doc.addImage(logo, 'PNG', centerX - 60, 10, 18, 16.5); // the shape of its 360 x 330 px

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(20);
            doc.text('BRAC University', centerX, 16, { align: 'center' });

            doc.setFont('helvetica', 'italic');
            doc.setFontSize(10);
            doc.text(`Page ${pageNumber} of ${totalPagesExp}`, pageW - L.marginLR + 10, 16, { align: 'right' });

            doc.setFont('helvetica', 'normal');
            doc.text('Kha 224, Bir Uttam Rafiqul Islam Avenue', centerX, 22, { align: 'center' });
            doc.text('Merul Badda, Dhaka 1212.', centerX, 26.5, { align: 'center' });

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(15);
            doc.text('GRADE SHEET', centerX, 35, { align: 'center' });
            doc.setFontSize(11);
            doc.text('UNOFFICIAL COPY', centerX, 41.5, { align: 'center' });

            const labelX = L.marginLR + 4;
            const colonX = labelX + 26;
            const valueX = colonX + 6;

            doc.setFont('helvetica', 'bolditalic');
            doc.setFontSize(10.5);
            doc.text('Student ID', labelX, 50.5);
            doc.text(':', colonX, 50.5);
            doc.text(student.id, valueX, 50.5);
            doc.text(student.programType, rightX, 50.5);

            doc.text('Name', labelX, 56.5);
            doc.text(':', colonX, 56.5);
            // On one line, so the site can read its own PDF: a long name gets smaller instead.
            doc.setFontSize(10.5 * Math.min(1, (rightX - valueX - 3) / doc.getTextWidth(student.name)));
            doc.text(student.name, valueX, 56.5);
            doc.setFontSize(10.5);
            doc.text(program, rightX, 56.5);

            // Reinforce the header row's bottom border: at some PDF viewer zoom
            // levels a thin hairline stroke can round away and disappear, so this
            // redraws it on top after the body fill for that row is painted.
            if (headerBottomY) {
                doc.setDrawColor(0, 0, 0);
                doc.setLineWidth(L.headBorderWidth);
                doc.line(L.marginLR, headerBottomY, pageW - L.marginLR, headerBottomY);
            }
        }

        doc.autoTable({
            startY: headerHeight,
            margin: { top: headerHeight, bottom: L.marginBottom, left: L.marginLR, right: L.marginLR },
            head: [[
                {
                    content: 'Course No',
                    styles: { lineWidth: { top: L.headBorderWidth, bottom: L.headBorderWidth, left: L.headBorderWidth } }
                },
                { content: 'Course Title', colSpan: 3 },
                { content: 'Credits Earned', styles: { halign: 'center' } },
                { content: 'Grade', styles: { halign: 'center' } },
                {
                    content: 'Grade Points',
                    styles: { halign: 'center', lineWidth: { top: L.headBorderWidth, bottom: L.headBorderWidth, right: L.headBorderWidth } }
                }
            ]],
            body,
            theme: 'plain',
            styles: {
                font: 'helvetica',
                fontSize: L.fontBody,
                cellPadding: { top: 1.6, bottom: 1.6, left: 1.5, right: 1.5 },
                textColor: [0, 0, 0],
                overflow: 'linebreak',
                valign: 'middle'
            },
            headStyles: {
                fillColor: L.headFill,
                textColor: L.headText,
                fontStyle: 'bold',
                fontSize: L.fontHead,
                cellPadding: { top: 1, bottom: 1, left: 1, right: 1 },
                lineWidth: { top: L.headBorderWidth, bottom: L.headBorderWidth },
                lineColor: [0, 0, 0]
            },
            columnStyles: Object.fromEntries(
                L.colWidths.map((w, i) => [i, { cellWidth: w }])
            ),
            rowPageBreak: 'avoid',
            didDrawCell: (hookData) => {
                if (hookData.section === 'head') {
                    headerBottomY = hookData.cell.y + hookData.cell.height;
                }
                // Same reinforcement as the header border above: a cell-level
                // lineWidth can look thinner/inconsistent against a matching
                // fill color on the other side of the line (e.g. the gray
                // CUMULATIVE row butting against the next gray SEMESTER band),
                // so redraw both the pre-SEMESTER and post-CUMULATIVE rules
                // explicitly, exactly like the header row's border, so the two
                // always render identically regardless of what's next to them.
                if (hookData.section === 'body') {
                    const lw = hookData.cell.styles.lineWidth;
                    if (lw && typeof lw === 'object') {
                        if (lw.top) {
                            summaryBorders.push({ page: hookData.pageNumber, width: lw.top, y: hookData.cell.y });
                        }
                        if (lw.bottom) {
                            summaryBorders.push({
                                page: hookData.pageNumber,
                                width: lw.bottom,
                                y: hookData.cell.y + hookData.cell.height
                            });
                        }
                    }
                }
            },
            didDrawPage: (hookData) => drawHeader(hookData.pageNumber)
        });

        // Draw every recorded summary-row border now that the whole table is
        // done, so none of them can be muted by a later row's fill.
        summaryBorders.forEach((border) => {
            doc.setPage(border.page);
            doc.setDrawColor(0, 0, 0);
            doc.setLineWidth(border.width);
            doc.line(L.marginLR, border.y, pageW - L.marginLR, border.y);
        });

        const watermarkMargin = 10;
        const maxWidth = pageW - watermarkMargin * 2;
        const maxHeight = pageH - watermarkMargin * 2;
        const watermark = createWatermarkImage(maxWidth, maxHeight);
        for (let i = 1; i <= doc.getNumberOfPages(); i++) {
            doc.setPage(i);
            doc.addImage(watermark, 'PNG', watermarkMargin, watermarkMargin, maxWidth, maxHeight);
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(7);
            doc.setTextColor(120, 120, 120);
            doc.text('*This is generated by should i retake website', pageW - L.marginLR, pageH - 6, { align: 'right' });
        }
        doc.putTotalPages(totalPagesExp);

        doc.save(fileName);
    }

    window.GradeSheetPDF = { loadScript, download };
})();
