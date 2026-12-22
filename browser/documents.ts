import { parseText } from "../src/lib/parse";
const asset = (file: string) => new URL(file, document.baseURI).href;
async function open(file: Blob) {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdf.GlobalWorkerOptions.workerSrc = asset("pdf.worker.min.mjs");
  const task = pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    maxImageSize: 24000000,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > 10) throw Error("Choose a PDF with at most ten pages.");
    return doc;
  } catch (e) {
    await task.destroy();
    throw e;
  }
}
async function render(
  page: import("pdfjs-dist/legacy/build/pdf.mjs").PDFPageProxy,
) {
  const bounds = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({
    scale: Math.min(3, 2400 / Math.max(bounds.width, bounds.height)),
  });
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvas, viewport }).promise;
  return canvas;
}
export async function preview(file: Blob, n: number) {
  if (file.type !== "application/pdf") return new Response(file);
  const doc = await open(file);
  try {
    const canvas = await render(await doc.getPage(n));
    const image = await new Promise<Blob | null>((done) => canvas.toBlob(done));
    if (!image) throw Error("Unable to render page.");
    return new Response(image, {
      headers: { "X-Pages": String(doc.numPages) },
    });
  } finally {
    await doc.loadingTask.destroy();
  }
}
async function recognize(input: Blob | HTMLCanvasElement) {
  const { createWorker } = (await import("tesseract.js")).default;
  const worker = await createWorker("eng", 1, {
    workerPath: asset("ocr/worker.min.js"),
    corePath: asset("ocr/tesseract-core-lstm.wasm.js"),
    langPath: asset("ocr"),
    workerBlobURL: false,
    cacheMethod: "none",
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error("OCR timed out.")), 60000);
    });
    return (await Promise.race([worker.recognize(input), timeout])).data.text;
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
export async function extractLocal(file: File) {
  let text = "",
    ocr = false;
  if (file.type === "application/pdf") {
    const doc = await open(file);
    try {
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        let part = "",
          last = 0;
        for (const item of (await page.getTextContent()).items) {
          if ("str" in item) {
            const y = item.transform[5];
            part += (Math.abs(y - last) > 3 ? "\n" : " ") + item.str;
            last = y;
          }
        }
        if (
          part.replace(/[^a-z0-9]/gi, "").length < 30 ||
          !/[0-9]/.test(part)
        ) {
          ocr = true;
          part = await recognize(await render(page));
        }
        text += part + "\n";
        page.cleanup();
        if (text.length > 150000) throw Error("PDF contains too much text.");
      }
    } finally {
      await doc.loadingTask.destroy();
    }
  } else {
    const image = await createImageBitmap(file);
    try {
      if (
        image.width * image.height > 24000000 ||
        Math.max(image.width, image.height) > 10000
      )
        throw Error("Image too large.");
      const canvas = document.createElement("canvas");
      const k = Math.min(1, 1900 / image.width, 2500 / image.height);
      canvas.width = image.width * k;
      canvas.height = image.height * k;
      canvas
        .getContext("2d")!
        .drawImage(image, 0, 0, canvas.width, canvas.height);
      ocr = true;
      text = await recognize(canvas);
    } finally {
      image.close();
    }
  }
  return {
    fields: parseText(text),
    method: ocr ? "Upload · Tesseract OCR" : "Upload · PDF text",
  };
}
