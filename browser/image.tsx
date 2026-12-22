import { createElement, type ImgHTMLAttributes } from "react";

export default function Image(
  props: ImgHTMLAttributes<HTMLImageElement> & { unoptimized?: boolean },
) {
  const attributes = { ...props };
  delete attributes.unoptimized;
  return createElement("img", attributes);
}
