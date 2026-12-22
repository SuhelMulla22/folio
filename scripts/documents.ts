import { PDFDocument, StandardFonts } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { randomBytes } from "node:crypto";
export const uniqueNumber = () =>
  "QA-" + randomBytes(4).toString("hex").toUpperCase();
export async function documentBytes(
  number: string,
  kind: "pdf" | "png" | "jpg" | "scan" | "multipage",
  year = 2026,
) {
  const rows = [
    "SYNTHETIC TAX INVOICE",
    "Supplier: Cedar Paper Works",
    "Supplier GSTIN: 27AAACX0001K1ZP",
    "Buyer GSTIN: 27AAACX9800K1Z0",
    "Invoice No: " + number,
    "Date: " + year + "-10-08",
    "Place of supply: 27",
    "Description       Qty     Price     GST %     Amount",
    "Printer paper     2      500      18      1000",
    "Taxable value: 1000",
    "CGST: 90",
    "SGST: 90",
    "IGST: 0",
    "Round off: 0",
    "Grand total: 1180",
  ];
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([600, 800]);
  if (kind === "pdf" || kind === "multipage") {
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const second = kind === "multipage" ? pdf.addPage([600, 800]) : null;
    rows.forEach((text, i) =>
      (second && i >= 9 ? second : page).drawText(text, {
        x: 40,
        y: 750 - 44 * (second ? i % 9 : i),
        size: 16,
        font,
      }),
    );
  } else {
    const canvas = createCanvas(1500, 2000),
      ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1500, 2000);
    ctx.fillStyle = "#1e2640";
    ctx.font = '38px Arial, "DejaVu Sans", sans-serif';
    rows.forEach((text, i) => ctx.fillText(text, 100, 116 + i * 110));
    if (kind === "png") return canvas.toBuffer("image/png");
    const jpg = canvas.toBuffer("image/jpeg", 90);
    if (kind === "jpg") return jpg;
    page.drawImage(await pdf.embedJpg(jpg), { width: 600, height: 800 });
  }
  return Buffer.from(await pdf.save());
}
