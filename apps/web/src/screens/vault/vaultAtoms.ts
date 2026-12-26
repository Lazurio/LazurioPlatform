import {
  parseVaultMembership,
  parseVaultPage,
} from "@lazurio/platform/launchpad/vault-page-view";
import { parseWaitingRequests } from "@lazurio/platform/launchpad/vault-requests-view";
import { launchpadAtom } from "~/host/launchpad";
import { ask, taken } from "../settings/readings";

/** The Environment's vault and where the person stands in it. Without the
 * second the state still shows, with what can be done by anyone. */
export const vaultAtom = launchpadAtom("vault:page", async (signal) => {
  const [page, person] = await Promise.all([
    ask("/api/vault", { signal }),
    ask("/api/vault/membership", { body: {}, signal }).catch(() => null),
  ]);
  return {
    model: taken(page.ok ? parseVaultPage(page.value) : null),
    person: person?.ok === true ? parseVaultMembership(person.value) : null,
  };
});

/** What agents wait for: a value the person writes on the Launchpad's page,
 * straight into the vault. */
export const requestsAtom = launchpadAtom("vault:requests", async (signal) => {
  const { ok, value } = await ask("/api/vault/requests", { signal });
  return taken(ok ? parseWaitingRequests(value) : null);
});
