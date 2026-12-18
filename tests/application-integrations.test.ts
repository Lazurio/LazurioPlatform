import { expect, test } from "bun:test";
import {
  applicationOffers,
  verifiedContext,
} from "../src/integrations/applications";
import { accountDocument } from "./fixtures/account-document";

const orders = {
  organization: "example",
  module: "orders",
  name: "Orders",
  url: "https://orders.example.lazurio.app",
  role: "user",
  mcp: true,
};
const other = {
  ...orders,
  module: "returns",
  url: "https://returns.example.lazurio.app",
};
const account = (applications: unknown[]) => accountDocument({ applications });
test("offers use current roles in the owning Organization, independent of Module access or display name", () => {
  const offers = applicationOffers("Example", account([orders, other]));
  expect(offers?.map((x) => x.module)).toEqual(["orders", "returns"]);
  expect(offers?.[0]?.id).not.toEqual(offers?.[1]?.id);
  expect(applicationOffers("different", account([orders]))).toEqual([]);
  expect(applicationOffers("example", account([]))).toEqual([]);
  expect(
    applicationOffers("example", account([{ ...orders, role: "none" }])),
  ).toBeNull();
  expect(applicationOffers("example", account([orders, orders]))).toBeNull();
  expect(applicationOffers("example", null)).toBeNull();
  const changed = {
    ...account([orders]),
    operator: { initials: "B", login: "bob", avatar: null },
  };
  expect(applicationOffers("example", changed)?.[0]?.id).not.toBe(
    offers?.[0]?.id,
  );
});

const context = {
  module: "orders",
  deployment: "production",
  channel: "mcp",
  app_role: "user",
  person: {
    subject: "c65b8c2f-87fd-46a2-a476-211d4d395abc",
    username: "alena",
  },
};
test("a connection requires a live answer for this Application, role and connected person", () => {
  const answer = (data: unknown) => ({
    status: "completed",
    isError: false,
    structured: { status: "completed", result: { structuredContent: data } },
  });
  expect(verifiedContext("orders", answer(context))?.username).toBe("alena");
  for (const patch of [
    { module: "returns" },
    { deployment: "environment" },
    { app_role: "none" },
    { person: null },
    { channel: "webmcp" },
  ])
    expect(
      verifiedContext("orders", answer({ ...context, ...patch })),
    ).toBeNull();
  expect(
    verifiedContext("orders", { ...answer(context), isError: true }),
  ).toBeNull();
  expect(verifiedContext("orders", answer({ reason: "forbidden" }))).toBeNull();
});
