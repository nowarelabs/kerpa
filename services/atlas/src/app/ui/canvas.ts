// The C4 canvas.
//
// Konva (MIT) owns hit-testing, dragging and the scene graph. This class owns
// only the projection: one card per node, one curved edge per edge row, and a
// view transform that survives level changes. Every gesture reports back to the
// element, which turns it into a change set.

import Konva from "konva";

import { STATUS_COLOR, type EdgesRow, type NodesRow } from "../types.ts";

export interface CanvasOptions {
  onSelect: (id: string | null) => void;
  onMove: (node: NodesRow, x: number, y: number) => void;
  onDrill: (node: NodesRow) => void;
  /** A preview canvas pans nowhere: no dragging, no wheel zoom. */
  readOnly?: boolean;
}

const INK = "#111110";
const MUTED = "#8b8b84";
const LINE = "#e4e3de";
const ACCENT = "#0066ff";
const CARD = "#fffefb";

export class GraphCanvas {
  readonly #stage: Konva.Stage;
  readonly #edgeLayer: Konva.Layer;
  readonly #cardLayer: Konva.Layer;
  readonly #options: CanvasOptions;
  readonly #groups = new Map<string, Konva.Group>();
  readonly #resize: ResizeObserver;

  #nodes: NodesRow[] = [];
  #edges: EdgesRow[] = [];
  #selectedId: string | null = null;
  #query = "";
  #signature = "";
  #fitAfterDraw = true;

  constructor(container: HTMLElement, options: CanvasOptions) {
    this.#options = options;
    this.#stage = new Konva.Stage({
      container: container as HTMLDivElement,
      width: container.clientWidth || 800,
      height: container.clientHeight || 520,
    });
    this.#edgeLayer = new Konva.Layer({ listening: false });
    this.#cardLayer = new Konva.Layer();
    this.#stage.add(this.#edgeLayer, this.#cardLayer);

    this.#stage.draggable(options.readOnly !== true);
    if (options.readOnly !== true) {
      this.#stage.on("wheel", (event) => this.#zoomWheel(event));
    }
    this.#stage.on("click tap", (event) => {
      if (event.target === this.#stage) this.#options.onSelect(null);
    });

    this.#resize = new ResizeObserver(() => {
      this.#stage.width(container.clientWidth);
      this.#stage.height(container.clientHeight);
      this.#stage.batchDraw();
      if (this.#nodes.length > 0) this.fit(false);
    });
    this.#resize.observe(container);
  }

  setData(nodes: NodesRow[], edges: EdgesRow[], selectedId: string | null, query: string): void {
    const signature = [
      nodes.map((node) => node.id).join("|"),
      nodes.map((node) => `${node.x.toFixed(0)}:${node.y.toFixed(0)}`).join("|"),
      query,
    ].join("::");

    const changedShape = signature !== this.#signature;
    this.#nodes = nodes;
    this.#edges = edges;
    this.#selectedId = selectedId;
    this.#query = query.toLowerCase();
    this.#signature = signature;
    if (changedShape) this.#fitAfterDraw = true;

    this.#draw();
  }

  /** Fit every visible card into the viewport. */
  fit(animate = true): void {
    const width = this.#stage.width();
    const height = this.#stage.height();
    if (this.#nodes.length === 0 || width === 0 || height === 0) return;

    const xs = this.#nodes.map((node) => node.x);
    const ys = this.#nodes.map((node) => node.y);
    const maxX = Math.max(...this.#nodes.map((node) => node.x + node.width));
    const maxY = Math.max(...this.#nodes.map((node) => node.y + node.height));
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const boxWidth = Math.max(1, maxX - minX);
    const boxHeight = Math.max(1, maxY - minY);

    const padX = Math.min(140, width * 0.12);
    const padY = Math.min(110, height * 0.14);
    const scale = clamp(
      Math.min((width - padX * 2) / boxWidth, (height - padY * 2) / boxHeight),
      0.32,
      1.2,
    );
    const target = {
      x: width / 2 - (minX + boxWidth / 2) * scale,
      y: height / 2 - (minY + boxHeight / 2) * scale,
      scaleX: scale,
      scaleY: scale,
    };

    if (animate) {
      this.#stage.to({ ...target, duration: 0.32, easing: Konva.Easings.EaseOut });
    } else {
      this.#stage.scale({ x: scale, y: scale });
      this.#stage.position({ x: target.x, y: target.y });
      this.#stage.batchDraw();
    }
  }

  zoomBy(factor: number): void {
    const width = this.#stage.width();
    const height = this.#stage.height();
    const old = this.#stage.scaleX();
    const scale = clamp(old * factor, 0.22, 2.4);
    const point = { x: width / 2, y: height / 2 };
    const world = {
      x: (point.x - this.#stage.x()) / old,
      y: (point.y - this.#stage.y()) / old,
    };
    this.#stage.scale({ x: scale, y: scale });
    this.#stage.position({ x: point.x - world.x * scale, y: point.y - world.y * scale });
    this.#stage.batchDraw();
  }

  /** Draw attention to one card, for an agent-originated write. */
  flash(id: string): void {
    const group = this.#groups.get(id);
    const node = this.#nodes.find((candidate) => candidate.id === id);
    if (group === undefined || node === undefined) return;

    const ring = new Konva.Circle({
      x: group.x() + node.width / 2,
      y: group.y() + node.height / 2,
      radius: Math.max(node.width, node.height) * 0.42,
      stroke: ACCENT,
      strokeWidth: 1.4,
      dash: [4, 5],
      opacity: 0.9,
      listening: false,
    });
    this.#cardLayer.add(ring);
    ring.to({
      radius: ring.radius() + 44,
      opacity: 0,
      duration: 1.1,
      easing: Konva.Easings.EaseOut,
      onFinish: () => ring.destroy(),
    });
  }

  destroy(): void {
    this.#resize.disconnect();
    this.#stage.destroy();
  }

  #draw(): void {
    this.#edgeLayer.destroyChildren();
    this.#cardLayer.destroyChildren();
    this.#groups.clear();

    const visible = new Map(this.#nodes.map((node) => [node.id, node]));
    let index = 0;
    for (const edge of this.#edges) {
      const source = visible.get(edge.source_id);
      const target = visible.get(edge.target_id);
      if (source === undefined || target === undefined) continue;
      this.#drawEdge(source, target, edge, index++);
    }

    for (const node of this.#nodes) this.#drawCard(node);

    this.#edgeLayer.batchDraw();
    this.#cardLayer.batchDraw();

    if (this.#fitAfterDraw) {
      this.#fitAfterDraw = false;
      this.fit(true);
    }
  }

  #drawEdge(source: NodesRow, target: NodesRow, edge: EdgesRow, index: number): void {
    const from = borderPoint(source, target);
    const to = borderPoint(target, source);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.max(1, Math.hypot(dx, dy));
    const bend = clamp(distance * 0.16, 18, 64) * (index % 2 === 0 ? 1 : -1);
    const control = {
      x: (from.x + to.x) / 2 - (dy / distance) * bend,
      y: (from.y + to.y) / 2 + (dx / distance) * bend,
    };

    const async = edge.kind === "async";
    const tint = edge.kind === "data" ? "#b9b5a8" : "#c8c7c1";

    const shape = new Konva.Shape({
      listening: false,
      stroke: tint,
      fill: tint,
      strokeWidth: 1.15,
      dash: async ? [4, 4] : [],
      sceneFunc: (context, self) => {
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.quadraticCurveTo(control.x, control.y, to.x, to.y);
        context.strokeShape(self);

        const angle = Math.atan2(to.y - control.y, to.x - control.x);
        const size = 6;
        context.beginPath();
        context.moveTo(to.x, to.y);
        context.lineTo(to.x - size * Math.cos(angle - 0.42), to.y - size * Math.sin(angle - 0.42));
        context.lineTo(to.x - size * Math.cos(angle + 0.42), to.y - size * Math.sin(angle + 0.42));
        context.closePath();
        context.fillShape(self);
      },
    });
    this.#edgeLayer.add(shape);

    if (edge.label !== "") {
      const label = new Konva.Text({
        x: 0.25 * from.x + 0.5 * control.x + 0.25 * to.x,
        y: 0.25 * from.y + 0.5 * control.y + 0.25 * to.y - 14,
        text: edge.label,
        fontSize: 10,
        fontFamily: "JetBrains Mono, ui-monospace, monospace",
        fill: "#9a9a92",
        listening: false,
      });
      label.offsetX(label.width() / 2);
      this.#edgeLayer.add(label);
    }
  }

  #drawCard(node: NodesRow): void {
    const selected = node.id === this.#selectedId;
    const matched = this.#query === "" || node.name.toLowerCase().includes(this.#query);
    const status = STATUS_COLOR[node.status] ?? "#9aa0a6";
    const dim = !matched;

    const group = new Konva.Group({
      x: node.x,
      y: node.y,
      draggable: this.#options.readOnly !== true,
      opacity: dim ? 0.28 : 1,
    });
    this.#groups.set(node.id, group);

    const card = new Konva.Rect({
      width: node.width,
      height: node.height,
      cornerRadius: 12,
      fill: CARD,
      stroke: selected ? ACCENT : node.status === "changing" ? "#e9b45a" : LINE,
      strokeWidth: selected ? 1.6 : 1,
      dash: !selected && node.status === "changing" ? [5, 4] : [],
      shadowColor: selected ? ACCENT : "#1b1b18",
      shadowBlur: selected ? 22 : 12,
      shadowOpacity: selected ? 0.16 : 0.055,
      shadowOffsetY: selected ? 6 : 3,
      perfectDrawEnabled: false,
    });
    group.add(card);

    const level = new Konva.Text({
      x: 14,
      y: 13,
      text: node.level.toUpperCase(),
      fontSize: 9,
      fontStyle: "600",
      fontFamily: "DM Sans, system-ui, sans-serif",
      letterSpacing: 1.5,
      fill: MUTED,
      listening: false,
    });
    group.add(level);

    const dot = new Konva.Circle({
      x: node.width - 17,
      y: 17,
      radius: 3.2,
      fill: status,
      listening: false,
    });
    group.add(dot);

    const name = new Konva.Text({
      x: 14,
      y: 32,
      width: node.width - 28,
      height: 38,
      text: node.name,
      fontSize: 14.5,
      fontStyle: "600",
      fontFamily: "DM Sans, system-ui, sans-serif",
      fill: INK,
      wrap: "none",
      ellipsis: true,
      listening: false,
    });
    group.add(name);

    if (node.technology !== "") {
      const tech = new Konva.Text({
        x: 14,
        y: node.height - 28,
        width: node.width - 30,
        text: node.technology,
        fontSize: 10,
        fontFamily: "JetBrains Mono, ui-monospace, monospace",
        fill: "#8f8f88",
        wrap: "none",
        ellipsis: true,
        listening: false,
      });
      group.add(tech);
    }

    group.on("click tap", (event) => {
      event.cancelBubble = true;
      this.#options.onSelect(node.id);
    });
    group.on("dblclick dbltap", (event) => {
      event.cancelBubble = true;
      this.#options.onDrill(node);
    });
    group.on("dragstart", () => {
      this.#options.onSelect(node.id);
      this.#stage.container().style.cursor = "grabbing";
    });
    group.on("dragend", () => {
      this.#stage.container().style.cursor = "grab";
      this.#options.onMove(node, group.x(), group.y());
    });
    group.on("mouseenter", () => {
      this.#stage.container().style.cursor = "grab";
      card.shadowBlur(18);
      card.shadowOpacity(0.1);
      this.#cardLayer.batchDraw();
    });
    group.on("mouseleave", () => {
      this.#stage.container().style.cursor = "";
      card.shadowBlur(selected ? 22 : 12);
      card.shadowOpacity(selected ? 0.16 : 0.055);
      this.#cardLayer.batchDraw();
    });

    this.#cardLayer.add(group);
  }

  #zoomWheel(event: Konva.KonvaEventObject<WheelEvent>): void {
    event.evt.preventDefault();
    const old = this.#stage.scaleX();
    const pointer = this.#stage.getPointerPosition();
    if (pointer === null) return;

    const world = {
      x: (pointer.x - this.#stage.x()) / old,
      y: (pointer.y - this.#stage.y()) / old,
    };
    const direction = event.evt.deltaY > 0 ? 1 / 1.09 : 1.09;
    const scale = clamp(old * direction, 0.22, 2.4);

    this.#stage.scale({ x: scale, y: scale });
    this.#stage.position({
      x: pointer.x - world.x * scale,
      y: pointer.y - world.y * scale,
    });
    this.#stage.batchDraw();
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The point where a line from the node's center toward `target` leaves the card. */
function borderPoint(node: NodesRow, target: NodesRow): { x: number; y: number } {
  const centerX = node.x + node.width / 2;
  const centerY = node.y + node.height / 2;
  const targetX = target.x + target.width / 2;
  const targetY = target.y + target.height / 2;
  const dx = targetX - centerX;
  const dy = targetY - centerY;

  if (dx === 0 && dy === 0) return { x: centerX, y: centerY };

  const scaleX = dx === 0 ? Number.POSITIVE_INFINITY : node.width / 2 / Math.abs(dx);
  const scaleY = dy === 0 ? Number.POSITIVE_INFINITY : node.height / 2 / Math.abs(dy);
  const t = Math.min(scaleX, scaleY);

  return { x: centerX + dx * t, y: centerY + dy * t };
}
