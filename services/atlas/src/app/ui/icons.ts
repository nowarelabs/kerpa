// Line icons, built as SVG nodes.
//
// No icon font, no sprite request and no markup strings: each icon is a small
// set of paths that inherits `currentColor`.

const PATHS: Record<string, string[]> = {
  arrow: ["M4 10h12", "M11 5l5 5-5 5"],
  back: ["M16 10H4", "M9 5l-5 5 5 5"],
  plus: ["M10 4v12", "M4 10h12"],
  search: ["M9 3a6 6 0 1 0 0 12A6 6 0 0 0 9 3Z", "M13.2 13.2 18 18"],
  layers: ["M10 2 2 6l8 4 8-4-8-4Z", "M2 10l8 4 8-4", "M2 14l8 4 8-4"],
  activity: ["M2 11h4l2-6 4 12 2-6h4"],
  spark: ["M10 2v5", "M10 13v5", "M2 10h5", "M13 10h5", "M4.6 4.6l3 3", "M12.4 12.4l3 3"],
  check: ["M4 10.5 8 14l8-8"],
  trash: ["M3 5h14", "M7 5V3h6v2", "M5 5l1 12h8l1-12"],
  x: ["M5 5l10 10", "M15 5 5 15"],
  zoomIn: ["M9 3a6 6 0 1 0 0 12A6 6 0 0 0 9 3Z", "M13.2 13.2 18 18", "M6 9h6", "M9 6v6"],
  zoomOut: ["M9 3a6 6 0 1 0 0 12A6 6 0 0 0 9 3Z", "M13.2 13.2 18 18", "M6 9h6"],
  fit: ["M3 7V3h4", "M13 3h4v4", "M17 13v4h-4", "M7 17H3v-4"],
  chevron: ["M7 4l6 6-6 6"],
  dot: ["M10 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"],
  command: ["M7 3a2 2 0 1 0 0 4h6a2 2 0 1 0 0-4", "M7 17a2 2 0 1 1 0-4h6a2 2 0 1 1 0 4"],
  db: [
    "M10 3c4 0 6 1 6 2s-2 2-6 2-6-1-6-2 2-2 6-2Z",
    "M4 5v10c0 1 2 2 6 2s6-1 6-2V5",
    "M4 10c0 1 2 2 6 2s6-1 6-2",
  ],
  branch: [
    "M6 4v9",
    "M6 8a4 4 0 0 0 4 4h4",
    "M14 9v3",
    "M6 4a1.5 1.5 0 1 0 0-.1",
    "M14 16a1.5 1.5 0 1 0 0-.1",
  ],
};

export function icon(name: string, size = 16): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  for (const d of PATHS[name] ?? PATHS.dot) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}
