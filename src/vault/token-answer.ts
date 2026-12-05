// What a refused token request of the Bitwarden cloud's identity server
// may tell (#959): its OAuth error reduced to an allow-list and the cloud's
// own fixed error identifiers recognized as a sign, never its text. No
// dependency: the Launchpad's page reads a refusal's cause by the same
// lists (vault-page-view.ts).

/** The OAuth errors a refused token request is told by (RFC 6749 section
 * 5.2, and `access_denied` of section 4.1.2.1): the only words of an
 * identity server's answer that are kept. Any other error is `other`. */
export const tokenErrors = [
  "invalid_client",
  "invalid_grant",
  "invalid_request",
  "invalid_scope",
  "unauthorized_client",
  "access_denied",
] as const;

export type TokenError = (typeof tokenErrors)[number] | "other";

/** What the Bitwarden cloud's Identity says of a refused token request
 * beyond the OAuth error, recognized by its own fixed error identifiers,
 * never by its text. Both come from bitwarden/server's
 * `ClientVersionValidator`, which runs once the API key is accepted:
 * `client-version`, the request carried no client version
 * (`version_header_missing`), which is this Platform's to fix; and
 * `v2-encryption`, the client version is below the minimum for an account
 * with v2 encryption (`invalid_client_version`, the only case the
 * validator answers so: 2026.10.1 on bitwarden/server `main` as of
 * 2026-12-05), an account whose keys this Platform does not open anyway. */
export type TokenSign = "client-version" | "v2-encryption";

/** A refused token request as far as it is ever told: the OAuth error from
 * the allow-list (`other` for another one, null where the answer carries
 * none, such as a proxy's page) and a recognized sign, or null. Never the
 * answer's text, its `error_description` or any other field. */
export type TokenAnswer = Readonly<{
  error: TokenError | null;
  sign: TokenSign | null;
}>;

/** The `error` of a token request's answer, reduced to the allow-list. */
export function tokenAnswerOf(data: unknown): TokenAnswer {
  const error =
    typeof data === "object" && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>).error
      : undefined;
  if (typeof error !== "string")
    return Object.freeze({ error: null, sign: null });
  return Object.freeze({
    error: (tokenErrors as readonly string[]).includes(error)
      ? (error as TokenError)
      : "other",
    sign:
      error === "version_header_missing"
        ? "client-version"
        : error === "invalid_client_version"
          ? "v2-encryption"
          : null,
  });
}

export const isTokenError = (value: unknown): value is TokenError =>
  value === "other" || (tokenErrors as readonly unknown[]).includes(value);

export const isTokenSign = (value: unknown): value is TokenSign =>
  value === "client-version" || value === "v2-encryption";
