const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuidAnyCase = new RegExp(uuid.source, "i");

/** A Lazurio account's subject as the Environment gateway's oauth2-proxy
 * names it: the identity provider's `sub`, a Keycloak user id, a lowercase
 * UUID. Anything else names nobody. */
export const isAccountSubject = (value: unknown): value is string =>
  typeof value === "string" && uuid.test(value);

/** A Lazurio account's username (root decision 0203 point 4): the
 * lowercase GitHub login of the first sign-in or a name chosen by the same
 * rule, unique and never changed. 3 to 39 lowercase letters and digits,
 * single dashes only between them; never shaped like a UUID in any case (a
 * Keycloak username from before the change is the account's id) and never a
 * Keycloak service account's (`service-account-…`). Anything else is no
 * username. */
export const isLazurioUsername = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length >= 3 &&
  value.length <= 39 &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) &&
  !uuidAnyCase.test(value) &&
  !value.startsWith("service-account-");
