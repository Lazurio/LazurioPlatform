import { useGT } from "gt-react";
import type { ReactNode, Ref } from "react";
import { Notice } from "~/components/Notice";
import { OwnTab } from "~/components/OwnTab";
import { Page } from "~/components/Page";
import { SettingsSection } from "~/components/settings/settingsLayout";
import { Unfinished } from "~/components/Unfinished";
import { ReadingRow } from "../settings/ReadingRow";
import { useVault } from "./useVault";
import { VaultRequests, VaultRows } from "./VaultRows";

/** The vault's page in Apps: the passwords and keys agents work with here.
 * The Launchpad does not list what is in the vault, and neither does this
 * page. */
export default function VaultPage({
  above,
  titleRef,
}: Readonly<{
  /** The way back to the page that leads here. */
  above?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement> | undefined;
}>) {
  const gt = useGT();
  const vault = useVault();
  const view = vault.state === "read" ? vault.value : null;
  const account = view?.actions.find(({ control }) => control === "account");
  return (
    <Page title={gt`Vault`} titleRef={titleRef} above={above}>
      <p className="mt-3 text-muted-foreground text-sm">
        {gt`Passwords and keys the agents work with here.`}
      </p>
      <div className="mt-6 space-y-8">
        {account === undefined ? null : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-primary/12 px-4 py-3.5">
            <div className="min-w-0">
              <h2 className="font-medium text-sm">
                {gt`Complete your sign-in to the vault`}
              </h2>
              <p className="text-muted-foreground text-xs">
                {gt`Then you can add passwords and change them.`}
              </p>
            </div>
            <OwnTab size="sm" variant="default" href={account.href}>
              {gt`Complete`}
            </OwnTab>
          </div>
        )}
        <SettingsSection title={gt`This Environment`}>
          <ReadingRow title={gt`Vault`} reading={vault}>
            {(read) => (
              <VaultRows
                view={
                  account === undefined
                    ? read
                    : {
                        ...read,
                        actions: read.actions.filter(
                          (each) => each !== account,
                        ),
                      }
                }
              />
            )}
          </ReadingRow>
        </SettingsSection>
        <VaultRequests />
        {view === null || view.row === null ? null : (
          <Notice action={<Unfinished />}>
            {gt`Here you will see what is in the vault. First it has to be decided which names of passwords and accounts may be shown outside the vault, and to whom. Until then you see them once you open the vault.`}
          </Notice>
        )}
      </div>
    </Page>
  );
}
