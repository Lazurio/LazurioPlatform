import { expect, test } from "bun:test";
import { parseConnectionsOverview } from "@lazurio/platform/launchpad/connections-view";
import { computerState, phoneState } from "./devicesView";

const overview = (state: string, reason?: string, restart = false) => {
  const read = parseConnectionsOverview({
    kind: "connections",
    state,
    ...(reason === undefined ? {} : { reason }),
    devices: [],
    restart,
  });
  if (read === null) throw new Error("not read");
  return phoneState(read);
};

test("a phone is offered only where one can be paired", () => {
  expect(overview("ready")).toBe("ready");
  expect(overview("no-chatgpt")).toBe("sign-in");
  expect(overview("organization-ai")).toBe("organization-ai");
  expect(overview("team")).toBe("team");
  expect(overview("no-remote-control", "unsupported")).toBe("old-codex");
  expect(overview("no-remote-control", "connecting")).toBe("unavailable");
  expect(overview("no-remote-control")).toBe("unavailable");
  expect(overview("no-remote-control", "errored", true)).toBe("restart");
  expect(overview("no-remote-control", "unsupported", true)).toBe("old-codex");
});

test("a computer that updates itself is not called disconnected", () => {
  expect(computerState({ connected: false, updating: true })).toBe("updating");
  expect(computerState({ connected: true, updating: true })).toBe("connected");
  expect(computerState({ connected: false, updating: false })).toBe(
    "disconnected",
  );
});
