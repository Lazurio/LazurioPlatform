import type { BitwardenGuide as Guide } from "@lazurio/platform/launchpad/vault-page-view";
import { useGT } from "gt-react";
import { useState } from "react";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "~/components/ui/collapsible";
import { Icon } from "~/icons/Icon";
import { Picture } from "./Picture";

/** How the person adds the vault to the Bitwarden extension of their own
 * browser. Nothing is entered here, so it stays in Chat. */
export function BitwardenGuide({ guide }: Readonly<{ guide: Guide }>) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <SettingsSection title={gt`In your browser and ChatGPT Desktop`}>
      <Collapsible open={open} onOpenChange={setOpen}>
        <SettingsRow
          title={gt`Bitwarden extension`}
          description={gt`It fills in the passwords of the vault where you sign in yourself.`}
          control={
            <CollapsibleTrigger
              render={
                <Button size="sm" variant="outline">
                  {open ? gt`Hide the steps` : gt`Show the steps`}
                </Button>
              }
            />
          }
        />
        <CollapsiblePanel>
          <div className="grid gap-4 px-4 pt-1 pb-4 text-pretty text-sm leading-5.5 phone:px-4.5">
            {guide.first === null ? null : <p>{guide.first}</p>}
            <ol className="grid list-decimal gap-5 ps-5">
              {guide.steps.map((step) => (
                <li key={step.text}>
                  <div className="grid justify-items-start gap-2.5">
                    <p>{step.text}</p>
                    {step.value !== null ? (
                      <code className="wrap-anywhere select-all rounded-lg border bg-card px-2.5 py-1.5 text-xs leading-4.5">
                        {step.value}
                      </code>
                    ) : step.missing !== null ? (
                      <p className="text-muted-foreground">{step.missing}</p>
                    ) : null}
                    {step.link === null ? null : (
                      <Button
                        size="sm"
                        variant="outline"
                        render={
                          <a
                            href={step.link.href}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Icon name="external" />
                            {step.link.label}
                            <span className="sr-only">
                              {gt`(opens in a new tab)`}
                            </span>
                          </a>
                        }
                      />
                    )}
                    {step.picture === null ? null : (
                      <Picture {...step.picture} />
                    )}
                  </div>
                </li>
              ))}
            </ol>
            {guide.note === null ? null : (
              <p className="text-muted-foreground">{guide.note}</p>
            )}
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </SettingsSection>
  );
}
