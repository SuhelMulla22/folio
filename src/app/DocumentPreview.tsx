import { workspaceRequest } from "./transport";
import Image from "next/image";
import { useState, useEffect } from "react";
import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
export default function DocumentPreview({ url }: { url: string }) {
  const [page, setPage] = useState(1),
    [pages, count] = useState(1),
    [src, setSrc] = useState(""),
    [zoom, setZoom] = useState(false);
  useEffect(() => {
    let alive = true,
      image = "";
    workspaceRequest(url + "&preview=" + page)
      .then(async (r) => {
        if (!r.ok || !r.headers.get("content-type")?.startsWith("image/"))
          throw Error();
        const blob = await r.blob();
        if (alive) {
          image = URL.createObjectURL(blob);
          setSrc(image);
          count(Number(r.headers.get("X-Pages")) || 1);
        }
      })
      .catch(() => {
        if (alive) setSrc("error");
      });
    return () => {
      alive = false;
      if (image) URL.revokeObjectURL(image);
    };
  }, [url, page]);
  return (
    <>
      {pages > 1 && (
        <div className="pages">
          <button
            aria-label="Previous document page"
            disabled={page <= 1}
            onClick={() => {
              setSrc("");
              setPage(page - 1);
            }}
          >
            <ChevronLeft />
          </button>
          {page} / {pages}
          <button
            aria-label="Next document page"
            disabled={page === pages}
            onClick={() => {
              setSrc("");
              setPage(page + 1);
            }}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      <div className="sheet">
        {!src ? (
          <LoaderCircle className="loader" />
        ) : src === "error" ? (
          <p>Preview unavailable. Download the original above.</p>
        ) : (
          <Image
            unoptimized
            width={1800}
            height={2400}
            style={{ height: "auto" }}
            src={src}
            className={zoom ? "zoom" : ""}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setZoom(!zoom);
              }
            }}
            onClick={() => setZoom(!zoom)}
            title="Click to zoom"
            alt={"Invoice page " + page}
          />
        )}
      </div>
    </>
  );
}
