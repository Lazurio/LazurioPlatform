import { demoOnboarding } from "@lazurio/platform/launchpad/first-run";
import {
  parseVaultMembership,
  parseVaultPage,
  type VaultPageModel,
} from "@lazurio/platform/launchpad/vault-page-view";
import { parseWaitingRequests } from "@lazurio/platform/launchpad/vault-requests-view";
import { launchpadAtom } from "~/host/launchpad";
import { readShell } from "../settings/environmentAtoms";
import { ask, taken } from "../settings/readings";

/** Whether an address of the vault is absent because the Environment is a
 * public one without a vault (`withheldInPublic`): that is an answer, where
 * anywhere else it is a failed reading. */
const withheldHere = async (status: number, signal: AbortSignal) =>
  status === 404 && demoOnboarding(await readShell(signal));
const withheld: VaultPageModel = {
  status: { kind: "vault-status", state: "unsupported", reason: "no-tailnet" },
  setup: null,
  environment: null,
  name: null,
};

/** The Environment's vault and where the person stands in it. Without the
 * second the state still shows, with what can be done by anyone. */
export const vaultAtom = launchpadAtom("vault:page", async (signal) => {
  const [page, person] = await Promise.all([
    ask("/api/vault", { signal }),
    ask("/api/vault/membership", { body: {}, signal }).catch(() => null),
  ]);
  return {
    model: (await withheldHere(page.status, signal))
      ? withheld
      : taken(page.ok ? parseVaultPage(page.value) : null),
    person: person?.ok === true ? parseVaultMembership(person.value) : null,
  };
});

/** What agents wait for: a value the person writes on the Launchpad's page,
 * straight into the vault. */
export const requestsAtom = launchpadAtom("vault:requests", async (signal) => {
  const { ok, status, value } = await ask("/api/vault/requests", { signal });
  return (await withheldHere(status, signal))
    ? []
    : taken(ok ? parseWaitingRequests(value) : null);
});
