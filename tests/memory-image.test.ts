import { expect, test } from "bun:test";
import { deflateSync } from "node:zlib";
import {
  drawMemoryScene,
  memoryScene,
  pictureOnly,
} from "../src/launchpad/memory-image";
import { layoutOf } from "../src/launchpad/memory-layout";

// The picture of the memory map a person saves (plan LZD-0090, task 896):
// no title, text or metadata of a memory, in the picture or in its file.
// The saved file itself is tested in memory-image-browser.test.ts.

const scene = (
  names: readonly string[],
  colorOf = (_: string) => "#808080",
) => {
  const { nodes, links } = layoutOf(
    names,
    names
      .slice(1)
      .map((name) => ({ source: names[0] as string, target: name })),
  );
  return memoryScene(nodes, links, {
    paper: "#ffffff",
    line: "#cccccc",
    thickness: 1,
    arrows: true,
    nodeSize: 1,
    colorOf,
  });
};

test("what is drawn holds numbers and colours, never which memory a dot is", () => {
  const drawn = scene(["people/example-anna", "ideas/secret-plan", "x/y"]);
  expect(JSON.stringify(drawn)).not.toMatch(/anna|secret|people|ideas|x\/y/);
  expect(drawn).toEqual(scene(["a", "b", "c"]));
  for (const dot of drawn.dots)
    expect(Object.keys(dot).sort()).toEqual(["color", "r", "x", "y"]);
  expect(drawn.links).toEqual([
    [0, 1],
    [0, 2],
  ]);
});

test("the picture has the paper, every link with its arrow and every dot", () => {
  const calls: string[] = [];
  // A pen that knows shapes only: writing text with it would throw.
  const pen = Object.fromEntries(
    [
      "arc",
      "beginPath",
      "closePath",
      "fill",
      "fillRect",
      "lineTo",
      "moveTo",
      "setTransform",
      "stroke",
    ].map((name) => [name, () => calls.push(name)]),
  ) as unknown as CanvasRenderingContext2D;
  drawMemoryScene(pen, scene(["a", "b", "c"]));
  const count = (name: string) => calls.filter((call) => call === name).length;
  expect(count("fillRect")).toBe(1);
  expect(count("stroke")).toBe(2);
  expect(count("arc")).toBe(3);
  expect(count("fill")).toBe(2 + 3);
});

const chunk = (type: string, data: Uint8Array | string = "") => {
  const body = Buffer.concat([Buffer.from(type), Buffer.from(data)]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(body.length - 4);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(Bun.hash.crc32(body));
  return Buffer.concat([size, body, check]);
};
const start = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const head = chunk(
  "IHDR",
  new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]),
);
const pixels = chunk("IDAT", deflateSync(new Uint8Array([0, 1, 2, 3])));
const end = chunk("IEND");

test("the file keeps only the picture: no text, time, Exif, profile or tail", () => {
  const secret = "people/example-anna";
  const file = Buffer.concat([
    start,
    head,
    chunk("iCCP", secret),
    chunk("tEXt", `Title\0${secret}`),
    chunk("iTXt", secret),
    chunk("zTXt", secret),
    chunk("eXIf", secret),
    chunk("tIME", new Uint8Array(7)),
    pixels,
    chunk("prVt", secret),
    end,
    Buffer.from(secret),
  ]);
  const kept = pictureOnly(new Uint8Array(file));
  expect(Buffer.from(kept)).toEqual(Buffer.concat([start, head, pixels, end]));
});

test("a file that is not a whole PNG is refused, not saved", () => {
  const whole = Buffer.concat([start, head, pixels, end]);
  expect(() => pictureOnly(new Uint8Array(Buffer.from("not a png")))).toThrow();
  expect(() => pictureOnly(new Uint8Array(0))).toThrow();
  for (let size = 8; size < whole.length; size += 1)
    expect(() =>
      pictureOnly(new Uint8Array(whole.subarray(0, size))),
    ).toThrow();
});
