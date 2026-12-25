import { escapeHtml, printHtml } from "@/lib/html";
import { formatDate, formatDateTime, formatTaka, getRuntimeSiteSettings } from "@/lib/utils";

/** `value` goes to Excel, `text` to the screen, paper and PDF. */
export type ReportCell = { text: string; value: string | number };

export type ReportTableDocument = {
  title: string;
  columns: string[];
  rows: ReportCell[][];
};

export type ReportDocument = {
  title: string;
  fileName: string;
  from: string;
  to: string;
  groupBy: "day" | "month";
  generatedAt: string;
  summary: Array<{ label: string; value: string }>;
  tables: ReportTableDocument[];
};

export function formatUnits(value: number) {
  return new Intl.NumberFormat("en-BD", { maximumFractionDigits: 3 }).format(value);
}

/** Turns a month such as 2026-12 into Dec-2026. */
export function formatMonth(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})$/);
  if (!match) return value;

  const month = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)),
  );
  return `${month}-${match[1]}`;
}

export const textCell = (value: string): ReportCell => ({ text: value, value });
export const moneyCell = (value: number): ReportCell => ({ text: formatTaka(value), value });
export const unitsCell = (value: number): ReportCell => ({ text: formatUnits(value), value });

export const isNumericCell = (cell: ReportCell) => typeof cell.value === "number";

/** A column is right-aligned when it holds numbers. An empty table has no rows to tell. */
export const isNumericColumn = (table: ReportTableDocument, index: number) =>
  table.rows.length > 0 && isNumericCell(table.rows[0][index]);

function headerLines(report: ReportDocument) {
  const shop = getRuntimeSiteSettings();
  const contact = [
    shop.phone_number ? `Phone: ${shop.phone_number}` : null,
    shop.address ? `Address: ${shop.address}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  return {
    shopName: shop.site_name,
    lines: [
      ...(contact ? [contact] : []),
      `Range: ${formatDate(report.from)} to ${formatDate(report.to)} | Grouped by ${report.groupBy} | Generated: ${formatDateTime(report.generatedAt)}`,
    ],
  };
}

function buildReportHtml(report: ReportDocument) {
  const { shopName, lines } = headerLines(report);
  const table = (item: ReportTableDocument) => `
    <h2>${escapeHtml(item.title)}</h2>
    <table>
      <thead><tr>${item.columns
        .map((column, index) => `<th class="${isNumericColumn(item, index) ? "number" : ""}">${escapeHtml(column)}</th>`)
        .join("")}</tr></thead>
      <tbody>${
        item.rows
          .map(
            (row) =>
              `<tr>${row
                .map((cell) => `<td class="${isNumericCell(cell) ? "number" : ""}">${escapeHtml(cell.text)}</td>`)
                .join("")}</tr>`,
          )
          .join("") || `<tr><td colspan="${item.columns.length}">No data</td></tr>`
      }</tbody>
    </table>`;

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(shopName)} ${escapeHtml(report.title)}</title>
    <style>
      body { font-family: "Noto Sans Bengali", "Nirmala UI", "Segoe UI", Arial, sans-serif; color: #0f172a; margin: 22px; }
      h1 { margin: 0 0 6px; font-size: 21px; }
      h2 { margin: 16px 0 8px; font-size: 15px; }
      table { width: 100%; border-collapse: collapse; }
      thead { display: table-header-group; }
      tr { break-inside: avoid; }
      th, td { border: 1px solid #dbe2ea; padding: 6px 8px; font-size: 11px; text-align: left; }
      th { background: #f8fafc; }
      .number { text-align: right; }
      .meta { color: #475569; font-size: 12px; margin: 0 0 4px; }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(shopName)}: ${escapeHtml(report.title)}</h1>
    ${lines.map((line) => `<p class="meta">${escapeHtml(line)}</p>`).join("")}
    <h2>Summary</h2>
    <table><tbody>${report.summary
      .map((item) => `<tr><td>${escapeHtml(item.label)}</td><td class="number">${escapeHtml(item.value)}</td></tr>`)
      .join("")}</tbody></table>
    ${report.tables.map(table).join("")}
  </body>
</html>`;
}

export function printReport(report: ReportDocument) {
  return printHtml(buildReportHtml(report));
}

const pdfText = (value: string) => value.replace(/৳/g, "Tk ");

/** The PDF library cannot join Bangla letters, so such a report goes through the browser. */
function fitsPdfFont(report: ReportDocument) {
  const { shopName, lines } = headerLines(report);
  const texts = [
    shopName,
    ...lines,
    ...report.summary.flatMap((item) => [item.label, item.value]),
    ...report.tables.flatMap((table) => table.rows.flatMap((row) => row.map((cell) => cell.text))),
  ];

  return texts.every((value) => /^[\u0000-\u00ff]*$/.test(pdfText(value)));
}

/** Returns "print" when the browser's own "Save as PDF" has to be used. */
export async function exportReportPdf(report: ReportDocument): Promise<"saved" | "print"> {
  if (!fitsPdfFont(report)) {
    if (!printReport(report)) {
      throw new Error("This browser cannot print the report");
    }
    return "print";
  }

  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const { shopName, lines } = headerLines(report);
  const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const width = pdf.internal.pageSize.getWidth() - 80;

  pdf.setFontSize(14);
  pdf.text(pdfText(`${shopName}: ${report.title}`), 40, 34);
  pdf.setFontSize(10);

  let y = 52;
  for (const line of lines) {
    const wrapped = pdf.splitTextToSize(pdfText(line), width) as string[];
    pdf.text(wrapped, 40, y);
    y += wrapped.length * 13;
  }

  const lastY = () => (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  autoTable(pdf, {
    startY: y + 4,
    head: [["Summary", ""]],
    body: report.summary.map((item) => [item.label, { content: pdfText(item.value), styles: { halign: "right" as const } }]),
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [15, 23, 42] },
    theme: "grid",
  });

  for (const table of report.tables) {
    let startY = lastY() + 24;
    if (startY > pdf.internal.pageSize.getHeight() - 80) {
      pdf.addPage();
      startY = 40;
    }

    pdf.setFontSize(11);
    pdf.text(pdfText(table.title), 40, startY);
    autoTable(pdf, {
      startY: startY + 6,
      head: [
        table.columns.map((column, index) => ({
          content: column,
          styles: { halign: isNumericColumn(table, index) ? ("right" as const) : ("left" as const) },
        })),
      ],
      body: table.rows.length
        ? table.rows.map((row) =>
            row.map((cell) => ({
              content: pdfText(cell.text),
              styles: { halign: isNumericCell(cell) ? ("right" as const) : ("left" as const) },
            })),
          )
        : [[{ content: "No data", colSpan: table.columns.length }]],
      styles: { fontSize: 7.6, overflow: "linebreak", cellPadding: 3 },
      headStyles: { fillColor: [30, 64, 175] },
      theme: "grid",
    });
  }

  pdf.save(`${report.fileName}.pdf`);
  return "saved";
}

/** Excel allows 31 characters and no []:*?/\ in a sheet name, and each name once. */
function sheetNames(titles: string[]) {
  const used = new Set<string>();

  return titles.map((title) => {
    const base = title.replace(/[[\]:*?/\\]/g, " ").slice(0, 28).trim();
    let name = base;
    for (let copy = 2; used.has(name.toLowerCase()); copy += 1) {
      name = `${base} ${copy}`;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

export async function exportReportExcel(report: ReportDocument) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  const { shopName, lines } = headerLines(report);
  const heading = (value: string) => ({ value, fontWeight: "bold" as const });
  const names = sheetNames(["Summary", ...report.tables.map((table) => table.title)]);

  await writeExcelFile([
    {
      sheet: names[0],
      columns: [{ width: 34 }, { width: 24 }],
      data: [
        [heading(shopName)],
        [heading(report.title)],
        ...lines.map((line) => [line]),
        [],
        ...report.summary.map((item) => [item.label, item.value]),
      ],
    },
    ...report.tables.map((table, index) => ({
      sheet: names[index + 1],
      columns: table.columns.map(() => ({ width: 20 })),
      data: [table.columns.map(heading), ...table.rows.map((row) => row.map((cell) => cell.value))],
    })),
  ]).toFile(`${report.fileName}.xlsx`);
}
