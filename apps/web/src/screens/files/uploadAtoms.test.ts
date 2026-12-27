import { expect, test } from "bun:test";
import { uploadResult } from "./uploadAtoms";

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
