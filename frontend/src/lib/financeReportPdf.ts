/** Lightweight downloadable text PDF. Print uses the styled report view. */
export function buildFinanceReportPdf(lines: string[]) {
  const pdfText = (value: string) => value.replace(/[–—−]/g, "-").replace(/·/g, "|")
    .normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/[\\()]/g, "\\$&");
  const wrapped = lines.flatMap(line => line.match(/.{1,88}(?:\s|$)|.{1,88}/g) ?? [""]);
  const objects = ["", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>"];
  const pageIds: number[] = [];
  for (let index = 0; index < wrapped.length; index += 52) {
    const pageId = objects.length + 1;
    pageIds.push(pageId);
    const stream = "BT /F1 10 Tf 13 TL 42 748 Td\n" + wrapped.slice(index, index + 52)
      .map(line => "(" + pdfText(line.trim()) + ") Tj T*").join("\n") + "\nET";
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId + 1} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  objects[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[1] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map(id => id + " 0 R").join(" ")}] >>`;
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

export function downloadFinanceReport(content: HTMLElement, name: string) {
  const lines = [...content.querySelectorAll("h1,h2,h3,p,caption,tr,li,.budget-metrics .finance-panel")].flatMap(node => node instanceof HTMLTableRowElement
    ? [[...node.cells].map(cell => cell.textContent.trim()).join("  |  ")]
    : node.matches(".budget-metrics .finance-panel")
      ? [[...node.children].map(child => child.textContent.trim()).join("  ")]
      : node.closest(".budget-metrics") ? []
      : /^H[123]$/.test(node.tagName) ? ["", node.textContent.trim()] : [node.textContent.trim()]);
  const url = URL.createObjectURL(new Blob([buildFinanceReportPdf(lines)], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.trim().replace(/[^\p{L}\p{N}]+/gu, "-") || "budget-report"}.pdf`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
