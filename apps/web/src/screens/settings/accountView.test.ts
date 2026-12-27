import { expect, test } from "bun:test";
import {
  parseShellAccount,
  type ShellAccount,
} from "@lazurio/platform/shell/contract";
import { accesses, applications, githubLinked } from "./accountView";

const environment = (id: string, kind: string, githubId?: number) => ({
  id,
  label: null,
  kind,
  organizations: [],
  assignee: null,
  apps: {
    apps: `https://launchpad.${id}.lazurio.io/`,
    chat: null,
    automate: null,
  },
  // The same login on purpose: it says nothing about whose it is.
  ...(kind === "personal" ? { owner: "ada" } : {}),
  ...(githubId === undefined ? {} : { ownerIdentity: { githubId } }),
});
const account = (
  environments: readonly unknown[],
  identity?: Readonly<{ githubId?: number; subject?: string }>,
  extra: object = {},
): ShellAccount => {
  const read = parseShellAccount({
    schema: "lazurio.account.v1",
    locale: "en",
    operator: { initials: "A", login: "ada", avatar: null },
    environments,
    organizations: [],
    last: null,
    lastBySpace: {},
    favourites: {},
    preferences: { openApps: "tab" },
    identity,
    ...extra,
  });
  if (read === null) throw new Error("Expected a valid account document");
  return read;
};
const ids = (list: readonly Readonly<{ id: string }>[]) =>
  list.map(({ id }) => id);

test("an Osobní Prostředí is the person's own only by its identity", () => {
  const read = accesses(
    account(
      [
        environment("ada", "personal", 7),
        environment("bob", "personal", 8),
        environment("vm-01.example", "team"),
      ],
      { githubId: 7 },
    ),
  );
  expect(ids(read.own)).toEqual(["ada"]);
  expect(ids(read.others)).toEqual(["bob", "vm-01.example"]);
  expect(read.none).toBe(false);
});

test("that the person has none is said only where it is proven", () => {
  const me = { githubId: 7 };
  expect(accesses(account([], me)).none).toBe(true);
  expect(accesses(account([environment("bob", "personal", 8)], me)).none).toBe(
    true,
  );
  expect(accesses(account([environment("ada", "personal")], me)).none).toBe(
    false,
  );
  expect(accesses(account([environment("ada", "personal", 7)])).none).toBe(
    false,
  );
});

test("GitHub is linked only where the account proves it", () => {
  expect(githubLinked(null)).toBe(false);
  expect(githubLinked(account([]))).toBe(false);
  expect(githubLinked(account([], { githubId: 7 }))).toBe(true);
});

test("every application the person may open is there once", () => {
  const organization = {
    slug: "acme",
    name: "Acme",
    avatar: null,
    dashboard: "https://dashboard.lazurio.ai/orgs/acme",
  };
  const app = (module: string, url: string) => ({
    organization: "acme",
    module,
    name: module,
    url,
    role: "user",
  });
  const read = account([], undefined, {
    organizations: [organization],
    sharedApplications: [
      {
        ...app("orders", "https://orders.vm-01.example.lazurio.io"),
        host: { login: "bob" },
      },
    ],
    applications: [
      app("orders", "https://orders.acme.lazurio.app"),
      app("stock", "https://stock.acme.lazurio.app"),
    ],
  });
  expect(
    applications(read).map(({ name, host }) => [name, host?.login ?? null]),
  ).toEqual([
    ["orders", "bob"],
    ["stock", null],
  ]);
  expect(applications(account([]))).toEqual([]);
});
