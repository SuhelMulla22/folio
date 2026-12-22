import { createCanvas } from "@napi-rs/canvas";
import { createWorker } from "tesseract.js";
import { structure, modelConfig, type ModelConfig } from "./model";
import { parseText } from "./parse";
export { parseText };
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
