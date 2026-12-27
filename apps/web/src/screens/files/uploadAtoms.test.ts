import { expect, spyOn, test } from "bun:test";
import { uploadBytesAtOnce } from "@lazurio/platform/launchpad/upload-turns";
import { placeAtom } from "~/host/host";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { folderAtom } from "./filesAtoms";
import { cancelUpload, upload, uploadResult, uploadsAtom } from "./uploadAtoms";

test("only an answer that says so means that an upload is not stored", () => {
  const said = (status: number, answer: unknown) => {
    const state = uploadResult(status, answer);
    return state.kind === "failed" ? state.reason : state.kind;
  };
  expect(uploadResult(201, { name: "a (2).pdf", path: "", size: 1 })).toEqual({
    kind: "stored",
    name: "a (2).pdf",
  });
  // The Launchpad's own refusals, before anything is stored.
  expect(said(507, { error: "disk-full" })).toBe("disk-full");
  expect(said(400, { error: "upload-incomplete" })).toBe("interrupted");
  expect(said(409, { error: "name-unavailable" })).toBe("name");
  expect(said(404, { error: "not-found" })).toBe("folder");
  expect(said(503, { error: "documents-unavailable" })).toBe("other");
  expect(said(503, { error: "closing" })).toBe("other");
  // A gateway turned the request away.
  for (const status of [401, 403, 413, 429])
    expect(said(status, null)).toBe("other");
  // The file may be there: the answer was lost, replaced or cut short.
  for (const status of [500, 502, 503, 504])
    expect(said(status, null)).toBe("unanswered");
  expect(said(500, { error: "operation-failed" })).toBe("unanswered");
  expect(said(502, { error: "Bad Gateway" })).toBe("unanswered");
  // A refusal under a status it is not given with is somebody else's word.
  expect(said(500, { error: "disk-full" })).toBe("unanswered");
  expect(said(502, { error: "closing" })).toBe("unanswered");
  for (const answer of [null, {}, { name: 7 }, "a.pdf"])
    expect(said(201, answer)).toBe("unanswered");
  expect(said(200, null)).toBe("unanswered");
});

test("only an upload that has not begun is surely not stored once it is cancelled", () => {
  const real = globalThis.XMLHttpRequest;
  // The server may have the whole file before the browser says that the last
  // byte left. This one never says it.
  class Silent extends EventTarget {
    readonly upload = new EventTarget();
    open() {}
    setRequestHeader() {}
    send() {}
    abort() {
      this.dispatchEvent(new Event("abort"));
    }
  }
  globalThis.XMLHttpRequest = Silent as unknown as typeof XMLHttpRequest;
  try {
    // A large file goes alone.
    const large = new Uint8Array(uploadBytesAtOnce + 1);
    upload([new File([large], "a.txt"), new File(["b"], "b.txt")], []);
    const states = () =>
      appAtomRegistry.get(uploadsAtom).map(({ state }) => state);
    expect(states().map(({ kind }) => kind)).toEqual(["sending", "queued"]);
    const [first, second] = appAtomRegistry.get(uploadsAtom);
    cancelUpload(second?.id ?? 0);
    cancelUpload(first?.id ?? 0);
    expect(states()).toEqual([
      { kind: "cancelled", begun: true },
      { kind: "cancelled", begun: false },
    ]);
  } finally {
    globalThis.XMLHttpRequest = real;
  }
});

test("the folder is read after the first upload and after the last one, not after each", async () => {
  const real = globalThis.XMLHttpRequest;
  const sent: Stored[] = [];
  class Stored extends EventTarget {
    readonly upload = new EventTarget();
    readonly status = 201;
    readonly responseText = '{"name":"stored.txt"}';
    open() {}
    setRequestHeader() {}
    send() {
      sent.push(this);
    }
  }
  globalThis.XMLHttpRequest = Stored as unknown as typeof XMLHttpRequest;
  let lists = 0;
  const asked = spyOn(globalThis, "fetch").mockImplementation((async () => {
    lists += 1;
    return Response.json({ path: "many", entries: [] });
  }) as unknown as typeof fetch);
  appAtomRegistry.set(placeAtom, "many");
  const release = appAtomRegistry.mount(folderAtom("many"));
  try {
    await Bun.sleep(20);
    lists = 0;
    upload(
      Array.from({ length: 30 }, (_, index) => new File(["a"], `${index}`)),
      ["many"],
    );
    for (let request = sent.shift(); request; request = sent.shift()) {
      request.dispatchEvent(new Event("load"));
      await Bun.sleep(5);
    }
    expect(lists).toBe(2);
    await Bun.sleep(20);
    const read = appAtomRegistry.get(folderAtom("many"));
    expect([read._tag, read.waiting]).toEqual(["Success", false]);
  } finally {
    release();
    appAtomRegistry.set(placeAtom, null);
    asked.mockRestore();
    globalThis.XMLHttpRequest = real;
  }
});

test("small files go a few at a time, and each one that ends or is cancelled makes room for the next", async () => {
  const real = globalThis.XMLHttpRequest;
  const sent: Sent[] = [];
  class Sent extends EventTarget {
    readonly upload = new EventTarget();
    status = 0;
    responseText = "";
    open() {}
    setRequestHeader() {}
    send() {
      sent.push(this);
    }
    abort() {
      this.dispatchEvent(new Event("abort"));
    }
  }
  globalThis.XMLHttpRequest = Sent as unknown as typeof XMLHttpRequest;
  const asked = spyOn(globalThis, "fetch").mockImplementation((async () =>
    Response.json({ path: "few", entries: [] })) as unknown as typeof fetch);
  const mine = () =>
    appAtomRegistry
      .get(uploadsAtom)
      .filter(({ folder }) => folder[0] === "few");
  const kinds = () => mine().map(({ state }) => state.kind);
  try {
    upload(
      Array.from({ length: 7 }, (_, index) => new File(["a"], `${index}`)),
      ["few"],
    );
    expect(sent).toHaveLength(4);
    // The connection of one breaks, another is cancelled: the rest go on.
    sent[1]?.dispatchEvent(new Event("error"));
    cancelUpload(mine()[2]?.id ?? 0);
    expect(sent).toHaveLength(6);
    expect(kinds()).toEqual([
      "sending",
      "failed",
      "cancelled",
      "sending",
      "sending",
      "sending",
      "queued",
    ]);
    for (const { id } of mine()) cancelUpload(id);
    expect(kinds().filter((kind) => kind === "cancelled")).toHaveLength(6);
    expect(sent.length).toBeLessThanOrEqual(7);
  } finally {
    asked.mockRestore();
    globalThis.XMLHttpRequest = real;
  }
});
