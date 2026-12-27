import type {
  AccountSharedApplication,
  ShellAccount,
  ShellEnvironment,
} from "@lazurio/platform/shell/contract";
import { sameIdentity } from "@lazurio/platform/shell/env-frame";

/** The person's Osobní Prostředí and everything else they may open. Whose
 * one is, only the verified identities say; a login never does. `none` only
 * where the account proves that no personal one is theirs: one of an owner
 * it does not name may be. */
export function accesses(account: ShellAccount): Readonly<{
  own: readonly ShellEnvironment[];
  none: boolean;
  others: readonly ShellEnvironment[];
}> {
  const { identity } = account;
  const mine = ({ kind, ownerIdentity }: ShellEnvironment) =>
    kind === "personal" &&
    identity !== undefined &&
    sameIdentity(ownerIdentity, identity);
  // Whether the two can be compared at all, by the rule of `sameIdentity`.
  const known = ({ ownerIdentity }: ShellEnvironment) =>
    ownerIdentity?.subject !== undefined
      ? identity?.subject !== undefined
      : ownerIdentity?.githubId !== undefined &&
        identity?.githubId !== undefined;
  const own = account.environments.filter(mine);
  const others = account.environments.filter((each) => !mine(each));
  return {
    own,
    others,
    none:
      own.length === 0 &&
      others.every((each) => each.kind !== "personal" || known(each)),
  };
}

/** GitHub as a way to sign in: the account names the person's verified
 * GitHub id where it has one. That it names none is no proof there is
 * none. */
export const githubLinked = (account: ShellAccount | null): boolean =>
  account?.identity?.githubId !== undefined;

/** The applications the person may open: those colleagues share, then the
 * others. One of a Module that is shared too is not named twice. */
export function applications(account: ShellAccount): readonly Readonly<{
  url: string;
  name: string;
  organization: string;
  /** Who shares it; null for the Organization's own Application. */
  host: AccountSharedApplication["host"] | null;
}>[] {
  const shared = account.sharedApplications ?? [];
  const same = (a: AccountModule, b: AccountModule) =>
    a.module === b.module &&
    a.organization.toLowerCase() === b.organization.toLowerCase();
  return [
    ...shared,
    ...(account.applications ?? [])
      .filter((each) => !shared.some((other) => same(each, other)))
      .map((each) => ({ ...each, host: null })),
  ];
}
type AccountModule = Pick<AccountSharedApplication, "organization" | "module">;
