import type {
  BuddyPersonaShown,
  PersonaSave,
  PersonaSaveAnswer,
} from "../buddy/persona-save";
import {
  type BuddyFacts,
  type BuddyStatus,
  buddyStatus,
} from "../buddy/status";
import type { FolderProfile } from "../folder/profile";
import { stateFields } from "../folder/state-fields";
import { buddyRoutePaths } from "./buddy-paths";
import { BodyTooLarge, readJsonBody } from "./json-body";

// Buddy in the Launchpad (decision F63): his state and his persona, behind
// the admission of every `/api/*` route: the gateway's session revalidated
// and, for the POST, the hosted same-origin rule (Sec-Fetch-Site and Origin,
// hosted-trust.ts). Only where the recorded entry names Buddy's origin
// (`buddyOrigin`, a personal VM, decision F60); elsewhere every route answers
// 404 `buddy-absent`. Buddy GEN4 has no sign-in of his own; the sign-in
// routes of Buddy GEN3's Hermes are gone with him (plan LZD-0033 R9).
//
//   GET  /api/buddy                 {kind: "buddy", state, reason?,
//                                   signIn: {state}, locale}
//   POST /api/buddy/persona         {buddyName, address, user: {nominative,
//                                   accusative, dative}, revision, confirm?}
//                                   → persona {outcome, persona, applied}
//
// `GET /api/buddy` also names his persona (decision F65): his name, how he
// addresses the person, the person's name in three cases, whether the person
// confirmed them, the revision a change must name, and whether a change is
// still on its way to his running conversations (`pending`); null where
// there is none the installer would take. A change is written only while the
// persona's file is still at `revision` (null: there was none), else 409
// `persona-changed` with the persona as it is now; a member the installer
// would refuse is 400 `invalid-<member>` (`invalid-buddy-name`,
// `invalid-user-dative`, ...), `invalid-revision` or `invalid-confirm`; 409
// `persona-busy` or `persona-unsafe` write nothing either. Then F64's apply
// brings it to Buddy, as `lazurio buddy persona --apply` does: `applied` is
// what it did within a moment (`waiting` while Buddy is busy, which the
// Launchpad finishes once he is idle).
// The POST takes exactly its fields, as JSON of at most 16 KiB (413), only
// as `application/json` (415); another method is 405 and any query 400. The
// core never journals a name or a revision of the persona.

export { buddyRoutePaths };

export type BuddyLocale = FolderProfile["locale"];

/** What `GET /api/buddy` and `lazurio buddy status` answer. */
export type BuddyAnswer = BuddyStatus &
  Readonly<{ kind: "buddy"; locale: BuddyLocale }>;

export const buddyAnswer = (
  status: BuddyStatus,
  locale: BuddyLocale,
): BuddyAnswer => Object.freeze({ kind: "buddy", ...status, locale });

/** What `GET /api/buddy` answers: his state and his persona (F65). */
export type BuddyReading = BuddyAnswer &
  Readonly<{ persona: BuddyPersonaShown | null }>;

/** The one field a POST may add to its own. */
const optionalFields: Readonly<Record<string, string>> = {
  [buddyRoutePaths.persona]: "confirm",
};

const postFields: Readonly<Record<string, readonly string[]>> = {
  [buddyRoutePaths.persona]: ["buddyName", "address", "user", "revision"],
};

/** A persona's revision: the sha256 of its file, as F64 names it. */
const revisionShape = /^[0-9a-f]{64}$/;

type PersonaRequest =
  | Readonly<{
      update: Parameters<PersonaSave["save"]>[0];
      revision: string | null;
    }>
  | Readonly<{ error: string }>;

/** The persona's change from its fields: each name a string (its rules are
 * the installer's, in the core), the user's three cases exactly, the
 * revision the page read and `confirm` a boolean where it is sent. */
function personaRequest(value: Record<string, unknown>): PersonaRequest {
  const { buddyName, address, revision, confirm } = value;
  if (
    !(
      revision === null ||
      (typeof revision === "string" && revisionShape.test(revision))
    )
  )
    return { error: "invalid-revision" };
  if (confirm !== undefined && typeof confirm !== "boolean")
    return { error: "invalid-confirm" };
  if (typeof buddyName !== "string") return { error: "invalid-buddy-name" };
  if (typeof address !== "string") return { error: "invalid-address" };
  let user: Record<string, unknown>;
  try {
    user = stateFields(value.user, ["nominative", "accusative", "dative"]);
  } catch {
    return { error: "invalid-user" };
  }
  for (const name of ["nominative", "accusative", "dative"] as const)
    if (typeof user[name] !== "string")
      return { error: `invalid-user-${name}` };
  return {
    update: {
      buddyName,
      address,
      user: {
        nominative: user.nominative as string,
        accusative: user.accusative as string,
        dative: user.dative as string,
      },
      ...(confirm === true ? { confirm: true } : {}),
    },
    revision,
  };
}

/** A change's answer and its status: 400 for a refused member, 409 for
 * nothing written. */
const personaStatus = (answer: PersonaSaveAnswer): number =>
  answer.kind === "persona" ? 200 : answer.kind === "invalid" ? 400 : 409;

export function createBuddyRoutes(
  input: Readonly<{
    /** Whether the recorded entry names Buddy's origin. */
    present: () => boolean;
    facts: () => Promise<BuddyFacts>;
    /** His persona: read and changed (F65, `persona-save.ts`). */
    persona: Pick<PersonaSave, "read" | "save">;
    /** The Folder's profile locale. */
    locale: () => Promise<BuddyLocale>;
    headers: Readonly<Record<string, string>>;
    /** His step changed: his names were written. The shell document's `setup` is read anew, so his
     * bubble in Chat and Automate follows (decision F60's addendum of
     * 2026-10-26). */
    changed?: (() => void) | undefined;
  }>,
) {
  const response = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: input.headers });
  return Object.freeze({
    handles: (path: string) =>
      path === buddyRoutePaths.read || Object.hasOwn(postFields, path),
    async handle(
      request: Request,
      url: URL,
      timeout: (seconds: number) => void,
    ): Promise<Response> {
      if (!input.present()) return response({ error: "buddy-absent" }, 404);
      if ([...url.searchParams.keys()].length > 0)
        return response({ error: "invalid-query" }, 400);
      // The socket and the API, a ticket and one replaced ticket: within a
      // minute.
      timeout(60);
      if (url.pathname === buddyRoutePaths.read) {
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        const [facts, locale, persona] = await Promise.all([
          input.facts(),
          input.locale(),
          input.persona.read(),
        ]);
        const reading: BuddyReading = Object.freeze({
          ...buddyAnswer(buddyStatus(facts), locale),
          persona,
        });
        return response(reading);
      }
      if (request.method !== "POST")
        return response({ error: "method-not-allowed" }, 405);
      if (request.headers.get("content-type") !== "application/json")
        return response({ error: "invalid-content-type" }, 415);
      let value: Record<string, unknown>;
      try {
        const body = await readJsonBody(request);
        const fields = postFields[url.pathname] ?? [];
        // `confirm` is the persona's one optional field.
        const optional = optionalFields[url.pathname];
        value = stateFields(
          body,
          optional !== undefined &&
            body !== null &&
            typeof body === "object" &&
            Object.hasOwn(body, optional)
            ? [...fields, optional]
            : fields,
        );
      } catch (error) {
        if (error instanceof BodyTooLarge)
          return response({ error: "body-too-large" }, 413);
        return response({ error: "invalid-request" }, 400);
      }
      const asked = personaRequest(value);
      if ("error" in asked) return response({ error: asked.error }, 400);
      const answer = await input.persona.save(asked.update, asked.revision);
      if (answer.kind === "persona" && answer.outcome === "written")
        input.changed?.();
      return answer.kind === "invalid"
        ? response({ error: answer.reason }, 400)
        : response(answer, personaStatus(answer));
    },
  });
}
