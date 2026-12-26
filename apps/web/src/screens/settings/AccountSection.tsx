import { useAtomRefresh } from "@effect/atom-react";
import type {
  Shell,
  ShellAccount,
  ShellEnvironment,
} from "@lazurio/platform/shell/contract";
import { shellMessages } from "@lazurio/platform/shell/messages";
import { environmentIdentity, initialsOf } from "@lazurio/platform/shell/view";
import { useGT } from "gt-react";
import { OwnTab } from "~/components/OwnTab";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { accesses, githubLinked } from "./accountView";
import { accountAtom, useHere, useLanguage } from "./environmentAtoms";
import { ReadingRow } from "./ReadingRow";
import { type Reading, useReading } from "./readings";

/** The person's Lazurio account. It lives in the Dashboard, where every
 * change of it is made; here is what the Environment may read of it. */
export function AccountSection() {
  const gt = useGT();
  const here = useHere();
  const account = useReading(accountAtom);
  // Both documents or none: the account's addresses are in the first.
  const reading: Reading<
    Readonly<{
      account: ShellAccount | null;
      shell: Shell;
    }>
  > =
    here.state !== "read"
      ? here
      : account.state !== "read"
        ? account
        : {
            state: "read",
            retry: account.retry,
            value: {
              account: account.value,
              shell: here.value.shell,
            },
          };
  if (reading.state !== "read")
    return (
      <SettingsSection title={gt`Lazurio account`}>
        <ReadingRow title={gt`Lazurio account`} reading={reading}>
          {() => null}
        </ReadingRow>
      </SettingsSection>
    );
  const { shell, account: read } = reading.value;
  return (
    <>
      <Person account={read} settings={shell.account} />
      <SignIn account={read} settings={shell.account} />
      {read === null ? null : <Accesses account={read} shell={shell} />}
    </>
  );
}

function Person({
  account,
  settings,
}: Readonly<{ account: ShellAccount | null; settings: string }>) {
  const gt = useGT();
  const again = useAtomRefresh(accountAtom);
  const login = account?.operator.login ?? null;
  const open = (
    <OwnTab size="sm" href={settings}>
      {gt`Open the account`}
    </OwnTab>
  );
  if (account === null)
    return (
      <SettingsSection title={gt`Lazurio account`}>
        <SettingsRow
          title={gt`The account could not be read here`}
          description={gt`Your name, sign-in and accesses are in the account itself.`}
          control={
            <>
              <Button size="sm" variant="ghost" onClick={again}>
                {gt`Try again`}
              </Button>
              {open}
            </>
          }
        />
      </SettingsSection>
    );
  return (
    <SettingsSection title={gt`Lazurio account`}>
      <SettingsRow
        title={
          <span className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/24 font-medium text-sm"
            >
              {account.operator.initials ?? initialsOf(login ?? "L")}
            </span>
            {login ?? gt`Lazurio account`}
          </span>
        }
        description={gt`Your name, photo and e-mail are changed in the account.`}
        control={open}
      />
    </SettingsSection>
  );
}

function SignIn({
  account,
  settings,
}: Readonly<{ account: ShellAccount | null; settings: string }>) {
  const gt = useGT();
  const linked = githubLinked(account);
  const manage = (way: string) => (
    <OwnTab size="sm" href={settings}>
      {gt`Manage`}
      <span className="sr-only">{way}</span>
    </OwnTab>
  );
  return (
    <SettingsSection title={gt`Sign-in`}>
      <SettingsRow
        title="GitHub"
        description={
          // The account's login may be a Lazurio username, so it is not said
          // to be the GitHub one.
          linked ? undefined : gt`The account shows whether it is linked.`
        }
        control={
          linked ? (
            <>
              <span className="text-success-foreground text-xs">
                {gt`Linked`}
              </span>
              {manage("GitHub")}
            </>
          ) : (
            manage("GitHub")
          )
        }
      />
      {["Google", "Microsoft"].map((way) => (
        <SettingsRow
          key={way}
          title={way}
          description={gt`The account shows whether it is linked.`}
          control={manage(way)}
        />
      ))}
    </SettingsSection>
  );
}

function Accesses({
  account,
  shell,
}: Readonly<{ account: ShellAccount; shell: Shell }>) {
  const gt = useGT();
  const { own, none, others } = accesses(account);
  const shared = account.sharedApplications ?? [];
  return (
    <>
      {own.length === 0 && !none ? null : (
        <SettingsSection title={gt`Personal Environment`}>
          {none ? (
            <SettingsRow
              title={gt`You do not have one yet`}
              description={gt`A place for your own tasks and conversations.`}
              control={
                <OwnTab size="sm" href={shell.dashboard}>
                  {gt`Open the Dashboard`}
                </OwnTab>
              }
            />
          ) : null}
          {own.map((environment) => (
            <Access
              key={environment.id}
              environment={environment}
              shell={shell}
            />
          ))}
        </SettingsSection>
      )}
      <SettingsSection title={gt`My accesses`}>
        {others.length + shared.length === 0 ? (
          <SettingsRow
            title={gt`No other access`}
            description={gt`An Admin of the Organization gives you one.`}
          />
        ) : null}
        {others.map((environment) => (
          <Access
            key={environment.id}
            environment={environment}
            shell={shell}
          />
        ))}
        {shared.map(({ url, name, host }) => (
          <SettingsRow
            key={url}
            title={name}
            description={[
              gt`Only the application`,
              host.name ?? (host.login === null ? null : `@${host.login}`),
            ]
              .filter((part) => part !== null)
              .join(" · ")}
          />
        ))}
      </SettingsSection>
    </>
  );
}

/** An Environment as the shell names it everywhere, with its Organization. */
function Access({
  environment,
  shell,
}: Readonly<{ environment: ShellEnvironment; shell: Shell }>) {
  const copy = shellMessages(useLanguage());
  const identity = environmentIdentity(shell, environment.id, copy);
  return (
    <SettingsRow
      title={identity?.name ?? environment.id}
      description={[
        identity?.who,
        ...environment.organizations.map(
          (slug) =>
            shell.organizations.find(
              (each) => each.slug.toLowerCase() === slug.toLowerCase(),
            )?.name ?? slug,
        ),
      ]
        .filter(Boolean)
        .join(" · ")}
    />
  );
}
