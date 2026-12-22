import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { mkdirSync, writeFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { checkDigit, type Invoice } from "../src/lib/gst";

const gst = (n: number, state = "27") => {
  const s = state + "AAACX" + String(n).padStart(4, "0") + "K1Z";
  return s + checkDigit(s);
};
const names = [
  "Apex Technologies",
  "Shree Enterprises",
  "Orbit Solutions",
  "Mehta Traders",
  "Blue Dart Logistics",
  "Global Infotech",
  "Reliance Retail",
  "Vertex Systems",
  "Kumar Associates",
  "Prime Supplies",
  "Metro Industries",
  "Nexus Consulting",
];
const errors = ["checksum", "split", "total", "duplicate"];
async function main() {
  mkdirSync("data/samples", { recursive: true });
  const records: {
    truth: Invoice;
    file: string;
    client: number;
    issue: string;
    year: number;
    layout: string;
    buyer: string;
  }[] = [];
  const amounts = [41200, 15800, 63500, 28500, 8700, 22900, 47000, 19800];
  for (let i = 0; i < 150; i++) {
    const client = i < 120 ? 0 : i < 140 ? 1 : 2;
    const index = i % 12;
    const day = new Date(Date.UTC(2026, 11, 18 - Math.floor(i / 3) * 3));
    const state = ["27", "29", "07"][client];
    const local = i % 3 !== 1;
    const pos = state;
    const buyer = gst(9800 + client, state);
    const taxable = amounts[i] || 2000 + ((i * 37) % 490) * 100;
    const n = i % 20;
    const issue =
      n === 1
        ? errors[0]
        : n === 4
          ? errors[1]
          : n === 9
            ? errors[2]
            : n === 15
              ? errors[3]
              : "";
    let f: Invoice = {
      supplier: names[index],
      gstin: gst(index + 1, local ? state : "24"),
      buyer,
      number:
        [
          "INV",
          "SE",
          "ORB",
          "MT",
          "BD",
          "GI",
          "RR",
          "VS",
          "KA",
          "PS",
          "MI",
          "NC",
        ][index] +
        "-" +
        (2084 - i),
      date: day.toISOString().slice(0, 10),
      pos,
      taxable,
      cgst: local ? (taxable * 9) / 100 : 0,
      sgst: local ? (taxable * 9) / 100 : 0,
      igst: local ? 0 : (taxable * 18) / 100,
      round: 0,
      total: (taxable * 118) / 100,
      lines: [
        {
          description: "Office supplies",
          qty: 2,
          price: taxable / 2,
          rate: 18,
          amount: taxable,
        },
      ],
    };
    if (i % 4 === 2) {
      f.lines = [
        {
          description: "Packing paper",
          qty: 2,
          price: taxable / 4,
          rate: 18,
          amount: taxable / 2,
        },
        {
          description: "Storage boxes",
          qty: 1,
          price: taxable / 2,
          rate: 18,
          amount: taxable / 2,
        },
      ];
    }
    if (issue === "checksum")
      f.gstin = f.gstin.slice(0, -1) + (f.gstin.endsWith("0") ? "1" : "0");
    if (issue === "split") {
      f.cgst = f.sgst = local ? 0 : (taxable * 9) / 100;
      f.igst = local ? (taxable * 18) / 100 : 0;
    }
    if (issue === "total") f.total += 100;
    if (issue === "duplicate") f = records[i - 1].truth as Invoice;
    const photo = i % 10 === 7;
    const file = `${String(i + 1).padStart(3, "0")}-${f.number}.${photo ? "jpg" : "pdf"}`;
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([600, 800]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const canvas = createCanvas(1500, 2000);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#c7c5be";
    ctx.fillRect(0, 0, 1500, 2000);
    ctx.translate(55, 35);
    ctx.rotate(0.009);
    const grad = ctx.createLinearGradient(0, 0, 1400, 1800);
    grad.addColorStop(0, "#ebebed");
    grad.addColorStop(1, "#fff");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1400, 1910);
    ctx.fillStyle = "#192341";
    const alternate = i % 4 === 2 && issue !== "duplicate";
    const rows = [
      "TAX INVOICE",
      `Supplier: ${f.supplier}`,
      `Supplier GSTIN: ${f.gstin}`,
      `Buyer GSTIN: ${f.buyer}`,
      `Invoice No: ${f.number}`,
      `Date: ${f.date}`,
      `Place of supply: ${f.pos}`,
      "Description         Qty      Price      GST %      Amount",
      ...f.lines.map(
        (l) =>
          `${l.description}     ${l.qty}      ${l.price}       ${l.rate}       ${l.amount}`,
      ),
      `Taxable value: ${f.taxable}`,
      `CGST: ${f.cgst}`,
      `SGST: ${f.sgst}`,
      `IGST: ${f.igst}`,
      "Round off: 0",
      `Grand total: ${f.total}`,
      "Synthetic document - amounts in INR",
    ];
    if (alternate) {
      rows.splice(
        1,
        6,
        `Bill No: ${f.number}`,
        `Dated: ${f.date.split("-").reverse().join("/")}`,
        `Seller: ${f.supplier}`,
        `Seller GSTIN: ${f.gstin}`,
        `Recipient GSTIN: ${f.buyer}`,
        `POS: ${f.pos}`,
      );
      rows[0] = "PURCHASE / TAX INVOICE";
      rows[10] = `Subtotal: ${f.taxable.toFixed(2)}`;
    }
    rows.forEach((text, j) => {
      page.drawText(text, {
        x: 45,
        y: 730 - j * 43,
        size: j === 0 ? 24 : 15,
        font,
        color: rgb(0.12, 0.15, 0.3),
      });
      ctx.font = `${j ? 36 : 52}px Arial, "DejaVu Sans", sans-serif`;
      ctx.fillText(text, 80, 125 + j * 108);
    });
    const raster = [32, 72, 112].includes(i);
    const scan = await PDFDocument.create();
    if (raster)
      scan
        .addPage([600, 800])
        .drawImage(await scan.embedJpg(canvas.toBuffer("image/jpeg", 91)), {
          width: 600,
          height: 800,
        });
    const bytes = photo
      ? canvas.toBuffer("image/jpeg", 91)
      : Buffer.from(await (raster ? scan : pdf).save());
    writeFileSync("data/samples/" + file, bytes);
    records.push({
      file,
      truth: f,
      client,
      buyer,
      year: 2026,
      issue,
      layout: photo
        ? "photo"
        : raster
          ? "scan"
          : alternate
            ? "bill"
            : "standard",
    });
  }
  writeFileSync("data/manifest.json", JSON.stringify(records, null, 2));
}
main();
