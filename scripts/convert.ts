// A fresh process bounds each conversion. The parent retains the database credentials.
import { extract } from "../src/lib/extract";
process.once(
  "message",
  async ({ content, mime }: { content: string; mime: string }) => {
    try {
      const result = await extract(
        Buffer.from(content, "base64"),
        mime === "application/pdf",
      );
      process.send?.(result, () => process.exit(0));
    } catch {
      process.exit(1);
    }
  },
);
