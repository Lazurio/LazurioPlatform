import { stateFields } from "../folder/state-fields";
import {
  type ConnectionCause,
  type ConnectionRefusal,
  connectionFields,
  connectPersonalBitwarden,
  disconnectPersonalBitwarden,
  inviteeFields,
  invitePersonalBitwarden,
  pilotEndField,
} from "../vault/connection";
import { type VaultHost, type VaultPhase, vaultStatus } from "../vault/flow";
import { BodyTooLarge, readJsonBody } from "./json-body";
import type { VaultAnswer } from "./vault-routes";

// A personal Environment connects its person's own Bitwarden in Settings →
// Vault (root decision 0203 point 7, plan DEV-6631 task 775; F53's
// amendment of 2026-10-16, (2)), behind the admission of every `/api/*`
// route (locally the token and same origin, behind the gateway its session
// and same origin for a write):
//
//   POST /api/vault/connect     {clientId, clientSecret, masterPassword}:
//                               exactly these keys, and on a personal 0197
//                               pilot `endPilot: true` beside them, the
//                               person's confirmation that the pilot ends
//                               (F53's addendum of 2026-12-03),
//                               JSON of at most 16 KiB;
//                               the agents' account is checked in the region
//                               that accepts its API key and kept
//                               (src/vault/connection.ts), and the one setup
//                               starts, answered as the Tools row's setup
//                               answers: 202 {kind: "vault-setting-up", job,
//                               phase} while it runs, then the status
//   POST /api/vault/invitee     {email}: the person asks to see the agents'
//                               passwords in their own Bitwarden too; the
//                               address is kept and invited at once, and the
//                               answer is their membership, as
//                               `POST /api/vault/membership` answers it
//   POST /api/vault/disconnect  {}: the account forgotten, the organization
//                               kept; 200 the status
//
// The values go from the body to the core and nowhere else: no answer,
// journal line or error holds one. Refusals are `{kind: "blocked",
// reason}`: 400 for values that are not the form's, 409 what the person or
// the cloud must change, 503 the cloud or the vault busy or not answering.
// A connection the cloud refused, or where it did not answer, also carries
// `cause` (`ConnectionCause`, #959): the stage, the region, the HTTP status
// and the sign-in's allow-listed OAuth error and sign.

export const vaultConnectionPaths = Object.freeze({
  connect: "/api/vault/connect",
  invitee: "/api/vault/invitee",
  disconnect: "/api/vault/disconnect",
});

const inputRefusals: ReadonlySet<ConnectionRefusal> = new Set([
  "client-id-invalid",
  "client-id-organization",
  "client-secret-invalid",
  "password-invalid",
  "email-invalid",
]);
const transientRefusals: ReadonlySet<ConnectionRefusal> = new Set([
  "rate-limited",
  "unreachable",
  "busy",
]);

export function createVaultConnectionRoutes(
  input: Readonly<{
    host: () => VaultHost;
    /** Starts the one setup, or joins the one that runs (vault-routes.ts). */
    setup: () => Promise<VaultAnswer>;
    /** The step of the setup that runs now, or null. */
    running: () => VaultPhase | null;
    headers: Readonly<Record<string, string>>;
  }>,
) {
  const response = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: input.headers });
  const blocked = (
    reason: ConnectionRefusal | "setting-up",
    cause?: ConnectionCause,
  ) =>
    response(
      { kind: "blocked", reason, ...(cause === undefined ? {} : { cause }) },
      reason === "setting-up"
        ? 409
        : inputRefusals.has(reason as ConnectionRefusal)
          ? 400
          : transientRefusals.has(reason as ConnectionRefusal)
            ? 503
            : 409,
    );

  /** A POST body with exactly these keys, and of the optional ones those it
   * has, as JSON from this page. */
  async function body(
    request: Request,
    keys: readonly string[],
    optional: readonly string[] = [],
  ): Promise<Record<string, unknown> | Response> {
    if (request.headers.get("content-type") !== "application/json")
      return response({ error: "invalid-content-type" }, 415);
    try {
      const value: unknown = await readJsonBody(request);
      const present =
        typeof value === "object" && value !== null && !Array.isArray(value)
          ? optional.filter((key) => Object.hasOwn(value, key))
          : [];
      return stateFields(value, [...keys, ...present]);
    } catch (error) {
      if (error instanceof BodyTooLarge)
        return response({ error: "body-too-large" }, 413);
      return response({ error: "invalid-request" }, 400);
    }
  }

  return Object.freeze({
    handles: (path: string) =>
      path === vaultConnectionPaths.connect ||
      path === vaultConnectionPaths.invitee ||
      path === vaultConnectionPaths.disconnect,
    async handle(request: Request, url: URL): Promise<Response> {
      if (request.method !== "POST")
        return response({ error: "method-not-allowed" }, 405);
      if ([...url.searchParams.keys()].length > 0)
        return response({ error: "invalid-query" }, 400);
      if (url.pathname === vaultConnectionPaths.connect) {
        const values = await body(request, connectionFields, [pilotEndField]);
        if (values instanceof Response) return values;
        // The confirmation is `true` or absent, nothing else.
        if (pilotEndField in values && values[pilotEndField] !== true)
          return response({ error: "invalid-request" }, 400);
        const connected = await connectPersonalBitwarden(
          input.host(),
          {
            clientId: values.clientId,
            clientSecret: values.clientSecret,
            masterPassword: values.masterPassword,
          },
          { endPilot: values[pilotEndField] },
        );
        if (connected.kind !== "vault-connected")
          return blocked(connected.reason, connected.cause);
        // The Environment creates its vault now, in the one setup the Tools
        // row and the start share.
        const started = await input.setup();
        return response(started.body, started.status);
      }
      if (url.pathname === vaultConnectionPaths.invitee) {
        const values = await body(request, inviteeFields);
        if (values instanceof Response) return values;
        // A setup that runs holds the account; it ends first.
        if (input.running() !== null) return blocked("setting-up");
        const invited = await invitePersonalBitwarden(input.host(), {
          email: values.email,
        });
        if (invited.kind === "vault-connection-refused")
          return blocked(invited.reason);
        return response(invited);
      }
      const empty = await body(request, []);
      if (empty instanceof Response) return empty;
      // A setup that runs holds the account; it ends first.
      if (input.running() !== null) return blocked("setting-up");
      const host = input.host();
      const disconnected = await disconnectPersonalBitwarden(host);
      if (disconnected.kind !== "vault-disconnected")
        return blocked(disconnected.reason);
      return response(await vaultStatus(host));
    },
  });
}
