import { createHash } from "node:crypto";
import Ajv2020, { type ValidateFunction } from "ajv/dist/2020";
import schema from "./lazurio-machine.v1.schema.json";

// F32 point 4. SHA-256 fingerprints of the wire values removed between
// Machines #2015 and #2070. Only exact matches may be discarded. These are
// not service definitions and must never be used to construct a catalog.
const retired = {
  // UTF-8 of each removed Organization service kind.
  kinds: [
    "9ddef1d77af355beb25021a624672c9cd521291a7b4219f4e3e50f0222be0832",
    "6d5c41fc42b470665b2c09a2a4591a3b11944a827b31fc5e0a23983bb4ff6843",
  ],
  // JSON.stringify of the former personal [id, kind, repository] constants.
  personal: "a007977663ad0310ada8c9aaa47b069f29665e30367adcf6f1d55222c9801e78",
};
const fingerprint = (value: string) =>
  createHash("sha256").update(value).digest("hex");

// The Organization item rules did not change except for the kind enum.
// Check even the fields about to be dropped. Never discard an unknown key,
// a bad port or a malformed repository along with a retired discriminator.
const list = schema.$defs.organization_workspace_vm.properties.services;
// Do not compile a second validator on the ordinary startup path.
let checkItem: ValidateFunction | undefined;
function validItem(item: unknown): boolean {
  checkItem ??= new Ajv2020({ strict: true }).compile({
    ...list.items,
    properties: {
      ...list.items.properties,
      kind: { type: "string" },
      repository: schema.$defs.repository,
    },
  });
  return checkItem(item);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only for decoded JSON. The entire result must pass the pinned schema. */
export function projectHandoverServices(
  input: unknown,
  removed = retired,
): unknown {
  if (
    !record(input) ||
    !record(input.machine) ||
    !Array.isArray(input.services)
  )
    return input;
  const { services, ...rest } = input;
  if (input.machine.kind === "personal-vm") {
    // Assignment-backed handovers have never allowed this field, even empty.
    if (!record(input.owner) || input.owner.kind !== "principal") return input;
    if (services.length === 0) return rest;
    const item: unknown = services[0];
    if (services.length !== 1 || !record(item) || !validItem(item))
      return input;
    const port = item.page_port;
    return typeof port === "number" &&
      port >= 18400 &&
      port <= 18499 &&
      fingerprint(JSON.stringify([item.id, item.kind, item.repository])) ===
        removed.personal
      ? rest
      : input;
  }
  if (input.machine.kind !== "workspace-vm" || services.length > list.maxItems)
    return input;
  // Keep the member even when empty, so an auth assignment still rejects it.
  const kept = services.filter(
    (item: unknown) =>
      !record(item) ||
      typeof item.kind !== "string" ||
      !removed.kinds.includes(fingerprint(item.kind)) ||
      !validItem(item),
  );
  return kept.length === services.length ? input : { ...rest, services: kept };
}
