import { createCanvas } from "@napi-rs/canvas";
import { createWorker } from "tesseract.js";
import { structure, modelConfig, type ModelConfig } from "./model";
import { draftSchema } from "./gst";
import sharp from "sharp";
async function ocr(bytes: Buffer) {
  const worker = await createWorker("eng", 1, {
    langPath: process.cwd() + "/data",
    cacheMethod: "none",
  });
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error("OCR timeout")), 45000);
      });
      return (await Promise.race([worker.recognize(bytes), timeout])).data.text;
    } finally {
      clearTimeout(timer);
    }
  } finally {
    await worker.terminate();
  }
}
async function read(bytes: Buffer, pdf: boolean) {
  if (!pdf) {
    const img = sharp(bytes, { limitInputPixels: 24000000 });
    const meta = await img.metadata();
    if (
      meta.width > 10000 ||
      meta.height > 10000 ||
      (meta.pages ?? 1) > 1 ||
      !["jpeg", "png"].includes(meta.format || "")
    )
      throw Error("Invalid scan");
    return {
      text: await ocr(
        await img
          .rotate()
          .resize({
            width: 1900,
            height: 2500,
            fit: "inside",
            withoutEnlargement: true,
          })
          .grayscale()
          .normalize()
          .png()
          .toBuffer(),
      ),
      method: "Tesseract OCR",
    };
  }
  const doc = await openPdf(bytes);
  try {
    if (doc.numPages > 10) throw Error("Too many pages");
    let text = "",
      scanned = false;
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      let part = "";
      let last = 0;
      for (const item of (await page.getTextContent()).items) {
        if ("str" in item) {
          const y = item.transform[5];
          part += (Math.abs(y - last) > 3 ? "\n" : " ") + item.str;
          last = y;
        }
      }
      if (part.replace(/[^a-z0-9]/gi, "").length < 30 || !/\d/.test(part)) {
        scanned = true;
        const canvas = await render(page);
        part = await ocr(canvas.toBuffer("image/png"));
      }
      text += part + "\n";
      if (text.length > 150000) throw Error("Text limit");
      page.cleanup();
    }
    return { text, method: scanned ? "Tesseract OCR" : "PDF text" };
  } finally {
    await doc.loadingTask.destroy();
  }
}
export function parseText(text: string) {
  const rows = text
    .split(/\n/)
    .map((r) => r.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  if (rows.some((row) => row.length > 4000))
    throw Error("Unsupported text row");
  const value = (label: string) => {
    const re = new RegExp(
      "^(?:" + label + ")(?:\\s*[:#=–]\\s*|\\s*-\\s+|\\s+)(.+)$",
      "i",
    );
    return (
      rows
        .map((r) => r.match(re)?.[1])
        .find(Boolean)
        ?.trim() || ""
    );
  };
  const amount = (label: string) => {
    const raw = value(label)
      .replace(/,/g, "")
      .match(/(?:^|\s|₹)(-?\d+(?:\.\d{1,2})?)\s*$/)?.[1];
    return raw === undefined ? null : Number(raw);
  };
  const registration = (label: string) => {
    const raw = value(label).toUpperCase();
    const compact = raw.replaceAll(" ", "");
    return compact.length === 15 ? compact : raw.split(" ")[0];
  };
  const date = value("(?:invoice |bill )?date|dated")
    .replace(/[./]/g, "-")
    .replace(
      /^(\d{1,2})-(\d{1,2})-(\d{4}).*$/,
      (_, d, m, y) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`,
    )
    .slice(0, 10);
  const lines = [];
  for (const row of rows) {
    const m = row
      .replace(/[,|]/g, "")
      .match(
        /^(?:Item\s*:?\s+)?(.+?)\s+(\d+\.?\d*)\s+(\d+\.?\d*)\s+(\d+\.?\d*)%?\s+(\d+\.?\d*)$/i,
      );
    if (m) {
      const numeric = (key: "qty" | "price" | "rate" | "amount", raw: string) =>
        draftSchema.shape.lines.element.shape[key].safeParse(+raw).data ?? null;
      lines.push({
        description:
          draftSchema.shape.lines.element.shape.description.safeParse(m[1])
            .data ?? "",
        qty: numeric("qty", m[2]),
        price: numeric("price", m[3]),
        rate: numeric("rate", m[4]),
        amount: numeric("amount", m[5]),
      });
    }
  }
  const candidate = {
    supplier: value(
      "(?:supplier(?: name)?|seller|vendor)(?! gstin)|sold by|from",
    ),
    gstin: registration("supplier gstin|seller gstin|GSTIN(?:/UIN)?"),
    buyer: registration("buyer gstin|recipient gstin|customer gstin"),
    number: (
      value("(?:invoice|bill|inv) ?(?:no\\.?|number)") ||
      rows
        .find((r) => /^(invoice|bill|inv) *#/i.test(r))
        ?.split("#")[1]
        ?.trim() ||
      ""
    ).split(" ")[0],
    date,
    pos: value("place of supply|POS|state code").match(/\d{2}/)?.[0] || "",
    taxable: amount("(?:total )?taxable(?: value| amount)?|sub ?total"),
    cgst: amount("CGST|central tax"),
    sgst: amount("SGST|state tax"),
    igst: amount("IGST|integrated tax"),
    round: amount("round[ -]?off"),
    total: amount(
      "grand total|invoice total|total amount|invoice value|total(?! taxable| tax\\b| gst\\b)",
    ),
    lines,
  };
  // Keep an invoice reviewable when OCR produced an invalid header value.
  // Never truncate a list of lines or infer a missing tax as zero.
  for (const key of [
    "supplier",
    "gstin",
    "buyer",
    "number",
    "date",
    "pos",
  ] as const) {
    if (!draftSchema.shape[key].safeParse(candidate[key]).success)
      candidate[key] = "";
  }
  for (const key of [
    "taxable",
    "cgst",
    "sgst",
    "igst",
    "round",
    "total",
  ] as const) {
    if (!draftSchema.shape[key].safeParse(candidate[key]).success)
      candidate[key] = null;
  }
  return draftSchema.parse(candidate);
}
export async function extract(
  bytes: Buffer,
  pdf: boolean,
  config: ModelConfig | null = modelConfig(),
) {
  const { text, method } = await read(bytes, pdf);
  if (config) {
    try {
      return {
        fields: await structure(text, config),
        method: method + " + model · " + config.model,
      };
    } catch {
      console.warn("Invoice model unavailable or invalid. Using local parser.");
      return {
        fields: parseText(text),
        method: method + " · model failed, local fallback",
      };
    }
  }
  return { fields: parseText(text), method };
}

async function openPdf(bytes: Buffer) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
    useSystemFonts: false,
    standardFontDataUrl:
      process.cwd().replaceAll("\\", "/") +
      "/node_modules/pdfjs-dist/standard_fonts/",
    maxImageSize: 24000000,
  });
  try {
    return await task.promise;
  } catch (e) {
    await task.destroy();
    throw e;
  }
}
async function render(page: import("pdfjs-dist").PDFPageProxy) {
  const box = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({
    scale: Math.min(3, 2400 / Math.max(box.width, box.height)),
  });
  const canvas = createCanvas(
    Math.floor(viewport.width),
    Math.floor(viewport.height),
  );
  await page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    viewport,
  }).promise;
  return canvas;
}
export async function preview(bytes: Buffer, num: number) {
  const doc = await openPdf(bytes);
  try {
    if (!Number.isInteger(num) || num < 1 || num > doc.numPages)
      throw Error("Page unavailable");
    const canvas = await render(await doc.getPage(num));
    return { pages: doc.numPages, png: canvas.toBuffer("image/png") };
  } finally {
    await doc.loadingTask.destroy();
  }
}
