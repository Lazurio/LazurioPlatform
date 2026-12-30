import { expect, test } from "bun:test";
import { desktopAuthorization } from "../src/integrations/desktop-oauth";

test("desktop verifies Executor's exact callback, provider, client, state and S256 challenge", () => {
  const endpoint = "https://issuer.example.test/authorize";
  const callback = "http://localhost:52832/api/oauth/callback";
  const url = new URL(endpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    state: "expected",
    client_id: "client",
    redirect_uri: callback,
    code_challenge_method: "S256",
    code_challenge: "A".repeat(43),
  }).toString();
  const accepts = (value: string) =>
    desktopAuthorization(value, "expected", callback, endpoint, "client");
  expect(accepts(url.href)).toBe(true);
  const resource = "https://resource.example.test/mcp";
  const mcp = new URL(url);
  const acceptsMcp = () =>
    desktopAuthorization(
      mcp.href,
      "expected",
      callback,
      endpoint,
      "client",
      resource,
    );
  expect(acceptsMcp()).toBe(false);
  mcp.searchParams.set("resource", resource);
  expect(acceptsMcp()).toBe(true);
  mcp.searchParams.append("resource", resource);
  expect(acceptsMcp()).toBe(false);
  mcp.searchParams.set("resource", "https://other.example.test/mcp");
  expect(acceptsMcp()).toBe(false);
  for (const [field, value] of Object.entries({
    state: "foreign",
    client_id: "other",
    redirect_uri: callback.replace("52832", "52831"),
    response_type: "token",
    response_mode: "fragment",
    code_challenge_method: "plain",
    code_challenge: "short",
  })) {
    const changed = new URL(url);
    changed.searchParams.set(field, value);
    expect(accepts(changed.href)).toBe(false);
    changed.searchParams.append(field, url.searchParams.get(field) ?? "query");
    expect(accepts(changed.href)).toBe(false);
  }
  for (const other of [
    "http://issuer.example.test/authorize",
    "https://user@issuer.example.test/authorize",
    "https://other.example.test/authorize",
    `${endpoint}/extra`,
  ]) {
    expect(accepts(url.href.replace(endpoint, other))).toBe(false);
  }
  expect(accepts(`${url.href}#fragment`)).toBe(false);
});
