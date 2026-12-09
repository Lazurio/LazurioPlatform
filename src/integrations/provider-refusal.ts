// A provider's answer when it refused to register Lazurio's client
// (Lazurio/LazurioPlatform#1092): pure, so the connect sessions, the
// Integrace page and Vlastní's form judge it alike.

/** What the provider's authorization server answered when it refused to
 * register Lazurio's client: its HTTP status, or the OAuth error code of its
 * answer (RFC 7591), whichever Executor's message carries. Never the rest of
 * the message, which may carry the provider's own text or an address
 * (#1092). */
export type ProviderRefusal = Readonly<{ status?: number; error?: string }>;

/** Whether a provider's answer is an established, lasting refusal of
 * Lazurio's client: a 4xx status other than a timeout or a rate limit, or
 * an OAuth error code other than a temporary one (Executor reads the code
 * only from a 4xx answer). A 5xx, a timeout, a rate limit or no answer at all
 * may clear on retry, so it is never said to be final (#1092). */
export function lastingRefusal(provider: unknown): boolean {
  if (typeof provider !== "object" || provider === null) return false;
  const { status, error } = provider as Record<string, unknown>;
  if (typeof status === "number")
    return (
      status >= 400 &&
      status <= 499 &&
      status !== 408 &&
      status !== 425 &&
      status !== 429
    );
  return (
    typeof error === "string" &&
    /^[a-z][a-z0-9_]{0,63}$/.test(error) &&
    error !== "temporarily_unavailable" &&
    error !== "server_error"
  );
}

/** The one answer a refusal reports for every address it tried: one that
 * may clear (the first such) wherever there is one, since that address may
 * work again; the last only where every answer was a lasting refusal
 * (#1092). */
export function refusalOfAll(
  answers: readonly ProviderRefusal[],
): ProviderRefusal {
  return (
    answers.find((answer) => !lastingRefusal(answer)) ?? answers.at(-1) ?? {}
  );
}
