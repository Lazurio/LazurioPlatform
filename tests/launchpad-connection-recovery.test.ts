import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createConnectionRecovery } from "../src/launchpad/connection-recovery";
import {
  longestRequestMs,
  quickReadMs,
  requestLimitMs,
} from "../src/launchpad/request-limit";

// What a dropped connection left unread (#1610): asked again only while it
// is missing, one at a time, until it is read; and the bounds of the page's
// requests, none of which ends one the Launchpad still works on.

test("only what is missing is read again, never twice at once, until it is read", async () => {
  let missing = true;
  let reads = 0;
  let answer = Promise.withResolvers<void>();
  const recover = createConnectionRecovery([
    {
      missing: () => missing,
      read: () => {
        reads += 1;
        return answer.promise;
      },
    },
    {
      missing: () => false,
      read: () => Promise.reject(new Error("not missing")),
    },
  ]);
  recover();
  recover();
  expect(reads).toBe(1);
  answer.reject(new Error("still down"));
  await Bun.sleep(0);
  answer = Promise.withResolvers<void>();
  recover();
  expect(reads).toBe(2);
  missing = false;
  answer.resolve();
  await Bun.sleep(0);
  recover();
  expect(reads).toBe(2);
});

test("a request's bound is longer than the server lets it work in silence", async () => {
  const server = await readFile(
    join(import.meta.dir, "..", "src", "launchpad", "server.ts"),
    "utf8",
  );
  const extended = [
    ...server.matchAll(/server\.timeout\(request, ([0-9_]+)\)/g),
  ].map((match) => Number(match[1]?.replaceAll("_", "")) * 1000);
  expect(Math.max(...extended)).toBeLessThan(longestRequestMs);
  // Bun's own idle deadline, which these reads never extend.
  expect(quickReadMs).toBeGreaterThan(10_000);
  expect(requestLimitMs("/api/catalog")).toBe(quickReadMs);
  expect(requestLimitMs("/api/tools/install")).toBe(longestRequestMs);
});
