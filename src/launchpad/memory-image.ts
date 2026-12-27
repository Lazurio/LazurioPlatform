import {
  fitView,
  type LayoutLink,
  type LayoutNode,
  radiusOf,
} from "./memory-layout";

// Apps → Brain: the picture of the map a person saves (plan LZD-0090, task
// 896). It is made in the viewer's browser and carries no title, text or
// metadata of a memory. Two things see to it: what draws the picture gets a
// scene of plain numbers and colours, so no name can reach it, and the file
// keeps only the parts of a PNG that are the picture itself. Pure:
// memory-panel.ts gives it the canvas and saves the file.

/** The picture's size in the map's own units and in pixels per unit: the
 * same from a phone and from a computer. */
export const memoryImageSize = Object.freeze({ w: 1200, h: 900, scale: 2 });

/** The map as numbers and colours: nothing here says what a dot is. */
export type MemoryScene = Readonly<{
  paper: string;
  line: string;
  thickness: number;
  arrows: boolean;
  dots: readonly Readonly<{ x: number; y: number; r: number; color: string }>[];
  /** Each link by the places of its two dots in `dots`. */
  links: readonly (readonly [number, number])[];
}>;

/** The scene of what the map shows now. */
export function memoryScene(
  nodes: readonly LayoutNode[],
  links: readonly LayoutLink[],
  look: Readonly<{
    paper: string;
    line: string;
    thickness: number;
    arrows: boolean;
    nodeSize: number;
    colorOf: (id: string) => string;
  }>,
): MemoryScene {
  const places = new Map(nodes.map((node, index) => [node.id, index]));
  return Object.freeze({
    paper: look.paper,
    line: look.line,
    thickness: look.thickness,
    arrows: look.arrows,
    dots: nodes.map((node) => ({
      x: node.x,
      y: node.y,
      r: radiusOf(node, look.nodeSize),
      color: look.colorOf(node.id),
    })),
    links: links.flatMap((link) => {
      const from = places.get(link.source.id);
      const to = places.get(link.target.id);
      return from === undefined || to === undefined
        ? []
        : [[from, to] as const];
    }),
  });
}

type Point = Readonly<{ x: number; y: number }>;
type Pen = Pick<
  CanvasRenderingContext2D,
  | "arc"
  | "beginPath"
  | "closePath"
  | "fill"
  | "fillRect"
  | "fillStyle"
  | "globalAlpha"
  | "lineTo"
  | "lineWidth"
  | "moveTo"
  | "setTransform"
  | "stroke"
  | "strokeStyle"
>;

/** Šipky: a head at the edge of the target's dot, as the wireframe draws
 * it, on the map and in the picture alike. */
export function drawArrow(
  context: Pick<Pen, "beginPath" | "closePath" | "fill" | "lineTo" | "moveTo">,
  from: Point,
  to: Point,
  radius: number,
  thickness: number,
) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const r = radius + 1;
  const tipX = to.x - Math.cos(angle) * r;
  const tipY = to.y - Math.sin(angle) * r;
  const head = 3 + 2.5 * thickness;
  context.beginPath();
  context.moveTo(tipX, tipY);
  context.lineTo(
    tipX - Math.cos(angle - 0.45) * head,
    tipY - Math.sin(angle - 0.45) * head,
  );
  context.lineTo(
    tipX - Math.cos(angle + 0.45) * head,
    tipY - Math.sin(angle + 0.45) * head,
  );
  context.closePath();
  context.fill();
}

/** Draws the whole scene, framed as "Celá mapa" frames it. */
export function drawMemoryScene(context: Pen, scene: MemoryScene) {
  const { w, h, scale } = memoryImageSize;
  const view = fitView(scene.dots, w, h);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.fillStyle = scene.paper;
  context.fillRect(0, 0, w * scale, h * scale);
  context.setTransform(
    scale * view.k,
    0,
    0,
    scale * view.k,
    scale * view.x,
    scale * view.y,
  );
  context.globalAlpha = 0.9;
  context.lineWidth = scene.thickness / Math.max(view.k, 0.35);
  context.strokeStyle = scene.line;
  context.fillStyle = scene.line;
  for (const [source, target] of scene.links) {
    const from = scene.dots[source];
    const to = scene.dots[target];
    if (from === undefined || to === undefined) continue;
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
    if (scene.arrows) drawArrow(context, from, to, to.r, scene.thickness);
  }
  context.globalAlpha = 1;
  for (const dot of scene.dots) {
    context.fillStyle = dot.color;
    context.beginPath();
    context.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
    context.fill();
  }
}

const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const pictureChunks: readonly string[] = ["IHDR", "PLTE", "IDAT", "IEND"];

/** The PNG with only the chunks that are the picture. A browser may add
 * others (text, a time, Exif, a colour profile), and anything may follow
 * the end; none of it is saved. Throws on what is not a whole PNG. */
export function pictureOnly(png: Uint8Array): Uint8Array<ArrayBuffer> {
  if (signature.some((byte, index) => png[index] !== byte))
    throw new Error("Not a PNG");
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const parts = [png.subarray(0, signature.length)];
  let at = signature.length;
  for (let type = ""; type !== "IEND"; ) {
    if (at + 12 > png.length) throw new Error("A cut PNG");
    const end = at + 12 + view.getUint32(at);
    if (end > png.length) throw new Error("A cut PNG");
    type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (pictureChunks.includes(type)) parts.push(png.subarray(at, end));
    at = end;
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
