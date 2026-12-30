import {
  parseVaultMembership,
  parseVaultPage,
  type VaultPageModel,
  type VaultPagePerson,
} from "@lazurio/platform/launchpad/vault-page-view";
import { useGT } from "gt-react";
import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Icon } from "~/icons/Icon";
import { ask, taken } from "../../settings/readings";

// What the steps of the vault share.

export const readVault = async (): Promise<VaultPageModel> => {
  const { ok, value } = await ask("/api/vault");
  return taken(ok ? parseVaultPage(value) : null);
};

export const readPerson = async (): Promise<VaultPagePerson> => {
  const { ok, value } = await ask("/api/vault/membership", { body: {} });
  return taken(ok ? parseVaultMembership(value) : null);
};

export const reasonOf = (value: unknown): unknown =>
  (value as Readonly<{ reason?: unknown }> | null)?.reason;

export const mark = (
  <span className="grid size-10 shrink-0 place-items-center rounded-[0.625rem] bg-primary/12 text-primary">
    <Icon name="lock" size={22} />
  </span>
);

/** What the step has to know could not be read. */
export function Unread({
  children,
  again,
}: Readonly<{ children: ReactNode; again: () => void }>) {
  const gt = useGT();
  return (
    <>
      <p role="status">{children}</p>
      <Button onClick={again}>{gt`Try again`}</Button>
    </>
  );
}

/** Why a step was refused, read out as it comes. */
export function Refusal({ children }: Readonly<{ children: string | null }>) {
  return (
    <p role="alert" className="text-destructive-foreground empty:hidden">
      {children}
    </p>
  );
}
