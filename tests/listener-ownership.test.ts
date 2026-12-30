import { expect, test } from "bun:test";
import { createConnection } from "node:net";
import {
  compareListenerGroup,
  observeConnected,
  parseListenerBindings,
} from "../src/modules/listener-ownership";

test("binding evidence retains per-process groups and exact socket addresses", () => {
  const bindings = parseListenerBindings(
    "p21\ng20\nu501\nf4\nn127.0.0.1:4100\np31\ng30\nu502\nf7\nn[::1]:4100\n",
    4100,
  );
  expect(bindings).toHaveLength(2);
  expect(bindings[1]).toEqual({
    pid: 31,
    group: 30,
    uid: 502,
    fd: 7,
    host: "::1",
    port: 4100,
  });
  expect(Object.isFrozen(bindings[0])).toBe(true);
  expect(
    compareListenerGroup({ kind: "observed", bindings }, "localhost", 4100, 20),
  ).toBe("foreign-group");
  expect(
    compareListenerGroup(
      { kind: "observed", bindings: bindings.slice(0, 1) },
      "127.0.0.1",
      4100,
      20,
    ),
  ).toBe("matches-process-group");
});

test("incomplete or unexpected lsof output cannot produce ownership evidence", () => {
  for (const output of [
    "n127.0.0.1:4100\n",
    "p21\ng20\nf4\nn127.0.0.1:4100\n",
    "p21\ng20\nu501\nf4\n",
    "p21\ng20\nu501\nf4\nn127.0.0.1:4101\n",
    "p21\ng20\nu501\nf4\nnexample.com:4100\n",
    "p21\ng20\nu501\nf4\nn127.0.0.1:4100\np31\ng30\nu501\n",
    "p21\ng20\nu501\nf4\nn127.0.0.1:4100->127.0.0.1:5100\n",
  ])
    expect(() => parseListenerBindings(output, 4100)).toThrow();
  expect(
    compareListenerGroup({ kind: "unavailable" }, "localhost", 4100, 20),
  ).toBe("unavailable");
  expect(
    compareListenerGroup(
      { kind: "observed", bindings: [] },
      "localhost",
      4100,
      20,
    ),
  ).toBe("not-observed");
});

test("wildcard binding is not equivalent to declared loopback even for matching group", () => {
  const bindings = parseListenerBindings("p21\ng20\nu501\nf4\nn*:4100\n", 4100);
  expect(
    compareListenerGroup({ kind: "observed", bindings }, "127.0.0.1", 4100, 20),
  ).toBe("binding-mismatch");
});

test("a connection on a port is seen while it is open, and none before or after it (root decision 0195 point 23)", async () => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("ok"),
  });
  const port = server.port as number;
  let socket: ReturnType<typeof createConnection> | undefined;
  try {
    expect(await observeConnected(port)).toBe(false);
    socket = createConnection({ host: "127.0.0.1", port });
    await new Promise((resolve) => socket?.once("connect", resolve));
    expect(await observeConnected(port)).toBe(true);
    socket.destroy();
    let connected = await observeConnected(port);
    for (let tries = 0; connected !== false && tries < 40; tries++) {
      await Bun.sleep(50);
      connected = await observeConnected(port);
    }
    expect(connected).toBe(false);
  } finally {
    socket?.destroy();
    server.stop(true);
  }
}, 10_000);
