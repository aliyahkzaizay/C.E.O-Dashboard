type Program = { name: string; planned: number; spent: number };
type TableRow = { cells: string[]; subtotal?: boolean; indented?: boolean };
type Table = { title: string; headers: string[]; rows: TableRow[] };
type Report = {
  clubName: string;
  name: string;
  period: string;
  archived?: string;
  limit: number;
  spent: number;
  unallocated: number;
  programs: Program[];
  tables: Table[];
  appendices: { title: string; lines: string[] }[];
};

const margin = 42;
const width = 528;
const bottom = 58;
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents: number) => currency.format(cents / 100);
const ink = "0.09 0.15 0.23";
const muted = "0.32 0.38 0.48";
const blue = "0.16 0.34 0.73";
const paleBlue = "0.91 0.94 0.99";
const teal = "0.03 0.49 0.44";
const rule = "0.87 0.90 0.94";

function printable(value: string) {
  return value.replace(/[–—−]/g, "-").replace(/·/g, "/").replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"').normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\x20-\x7e]/g, "?");
}

function wrap(value: string, available: number, size: number) {
  const length = Math.max(1, Math.floor(available / (size * 0.8)));
  const lines: string[] = [];
  let remaining = printable(value).trim();
  while (remaining.length > length) {
    const space = remaining.lastIndexOf(" ", length);
    const end = space > 0 ? space : length;
    lines.push(remaining.slice(0, end));
    remaining = remaining.slice(end).trimStart();
  }
  return [...lines, remaining];
}

export function buildFinanceReportPdf(report: Report) {
  const pages: string[][] = [];
  let page: string[] = [];
  let y = 0;

  function text(x: number, baseline: number, value: string, size = 10, color = ink, font = "F1") {
    const escaped = printable(value).replace(/[\\()]/g, "\\$&");
    page.push(`BT /${font} ${size} Tf ${color} rg ${x} ${baseline} Td (${escaped}) Tj ET`);
  }

  function box(x: number, base: number, w: number, h: number, color: string) {
    page.push(`${color} rg ${x} ${base} ${w} ${h} re f`);
  }

  function ruleAt(baseline: number) {
    box(margin, baseline, width, 0.6, rule);
  }

  function startPage(first = false) {
    page = [];
    pages.push(page);
    text(margin, 750, "C.E.O.", 16, blue, "F2");
    ruleAt(734);
    y = 708;
    if (first) {
      text(margin, y, "Fiscal budget report", 26, ink, "F2");
      y -= 23;
    }
    for (const line of wrap(`${report.clubName} / ${report.name}`, width, 11)) {
      text(margin, y, line, 11, ink, "F2");
      y -= 15;
    }
    text(margin, y, report.period, 10, muted);
    y -= 16;
    if (report.archived) {
      for (const line of wrap(report.archived, width, 9)) {
        text(margin, y, line, 9, muted);
        y -= 12;
      }
    }
    y -= 9;
  }

  function ensure(height: number) {
    if (y - height < bottom) startPage();
  }

  startPage(true);
  const cards = [
    ["Spending limit", report.limit],
    ["Total spent", report.spent],
    ["Remaining", report.limit - report.spent],
  ] as const;
  cards.forEach(([label, amount], index) => {
    const x = margin + index * 180;
    box(x, y - 58, 168, 58, paleBlue);
    text(x + 12, y - 18, label, 10, muted, "F2");
    text(x + 12, y - 42, money(amount), 17, ink, "F2");
  });
  y -= 78;

  if (report.programs.length) {
    const scale = report.programs.reduce((max, row) => Math.max(max, row.planned, row.spent), 1);
    ensure(64);
    text(margin, y, "Planned vs. spent by program", 14, ink, "F2");
    box(397, y - 1, 8, 8, blue);
    text(409, y, "Allocated", 9, muted);
    box(478, y - 1, 8, 8, teal);
    text(490, y, "Spent", 9, muted);
    y -= 23;
    for (const program of report.programs) {
      const label = wrap(program.name, 125, 9);
      const height = Math.max(36, label.length * 12 + 8);
      ensure(height);
      label.forEach((line, index) => text(margin, y - 3 - index * 12, line, 9, ink, "F2"));
      for (const [value, shift, color] of [[program.planned, 0, blue], [program.spent, -13, teal]] as const) {
        const w = 278 * value / scale;
        if (w > 0) box(180, y - 5 + shift, w, 8, color);
        text(185 + w, y - 4 + shift, money(value), 8, muted);
      }
      y -= height;
    }
    y -= 7;
  }
  const unallocated = `Unallocated spending limit: ${money(report.unallocated)}`;

  function drawTable({ title, headers, rows }: Table) {
    const first = headers.length === 5 ? 180 : 228;
    const cell = (width - first) / (headers.length - 1);
    function tableHeading(continued = false) {
      const lines = wrap(continued ? `${title} (continued)` : title, width, 12);
      ensure(lines.length * 15 + 48);
      for (const line of lines) {
        text(margin, y, line, 12, ink, "F2");
        y -= 15;
      }
      y -= 8;
      box(margin, y - 5, width, 19, paleBlue);
      headers.forEach((header, index) => {
        const x = index === 0 ? margin + 8 : margin + first + (index - 1) * cell + 8;
        text(x, y + 1, header, 8.5, muted, "F2");
      });
      y -= 17;
    }
    ensure(63);
    tableHeading();
    for (const row of rows) {
      const indent = row.indented ? 14 : 0;
      const lines = wrap(row.cells[0], first - 16 - indent, 9);
      const rowHeight = Math.max(19, lines.length * 12 + 5);
      if (y - rowHeight < bottom) {
        startPage();
        tableHeading(true);
      }
      if (row.subtotal) box(margin, y - rowHeight + 5, width, rowHeight, "0.96 0.97 0.99");
      lines.forEach((line, index) => text(margin + 8 + indent, y - 7 - index * 12, line, 9, ink, row.subtotal ? "F2" : "F1"));
      row.cells.slice(1).forEach((value, index) => {
        const right = margin + first + (index + 1) * cell - 8;
        const numeric = printable(value);
        text(right - numeric.length * 5.1, y - 7, numeric, 8.5, ink, "F3");
      });
      y -= rowHeight;
      ruleAt(y + 4);
    }
    y -= 22;
  }

  const programTable: Table = {
    title: "Program totals",
    headers: ["Program", "Allocated", "Spent", "Remaining"],
    rows: report.programs.map(program => ({
      cells: [program.name, money(program.planned), money(program.spent), money(program.planned - program.spent)],
    })),
  };
  const tables = programTable.rows.length ? [programTable, ...report.tables] : report.tables;
  for (const [index, table] of tables.entries()) {
    drawTable(table);
    if (index === 0) {
      ensure(20);
      text(margin, y, unallocated, 9, muted);
      y -= 22;
    }
  }

  for (const appendix of report.appendices) {
    ensure(31);
    text(margin, y, appendix.title, 12, ink, "F2");
    y -= 17;
    for (const item of appendix.lines) {
      for (const line of wrap(item, width, 9)) {
        ensure(14);
        text(margin, y, line, 9);
        y -= 13;
      }
    }
    y -= 15;
  }

  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>"];
  const ids: number[] = [];
  pages.forEach((commands, index) => {
    page = commands;
    ruleAt(47);
    text(margin, 31, "C.E.O. / Fiscal budget report", 9, muted);
    text(522, 31, `${index + 1} / ${pages.length}`, 9, muted);
    const pageId = objects.length + 1;
    ids.push(pageId);
    const stream = commands.join("\n");
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${pageId + 1} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objects[1] = `<< /Type /Pages /Count ${ids.length} /Kids [${ids.map(id => `${id} 0 R`).join(" ")}] >>`;
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const start = pdf.length;
  return pdf + `xref\n0 ${offsets.length}\n0000000000 65535 f \n`
    + offsets.slice(1).map(offset => String(offset).padStart(10, "0") + " 00000 n \n").join("")
    + `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
}

export function downloadFinanceReport(content: HTMLElement, summary: Omit<Report, "tables" | "appendices">) {
  const cells = (row: HTMLTableRowElement) => [...row.cells].map(cell => cell.textContent.trim());
  const tables = [...content.querySelectorAll("table")].flatMap(table => {
    const head = table.tHead?.rows[0];
    if (!head) return [];
    return [{
      title: table.caption?.textContent.trim() || "Budget breakdown",
      headers: cells(head),
      rows: [...table.tBodies].flatMap(body => [...body.rows].map(row => ({
        cells: cells(row),
        subtotal: row.classList.contains("budget-subtotal"),
        indented: row.cells[0]?.classList.contains("budget-indent"),
      }))),
    }];
  });
  const appendices = [...content.querySelectorAll("section")].flatMap(section => {
    const title = section.querySelector("h3")?.textContent.trim();
    return title ? [{ title, lines: [...section.querySelectorAll("li, p")].map(row => row.textContent.trim()) }] : [];
  });
  const url = URL.createObjectURL(new Blob([buildFinanceReportPdf({ ...summary, tables, appendices })], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${summary.name.trim().replace(/[^\p{L}\p{N}]+/gu, "-") || "budget-report"}.pdf`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
