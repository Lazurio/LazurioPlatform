import {
  addRow,
  type CustomForm,
  customBody,
  customFormView,
  customRefusal,
  customSaved,
  editCustomForm,
  type FieldLine,
  type FieldName,
  type KeyList,
  newCustomForm,
  parseCustomSettings,
  type RowList,
  removeRow,
  withArg,
  withField,
  withKey,
  withoutStoredBearer,
  withType,
} from "@lazurio/platform/launchpad/custom-server-form";
import { fill } from "@lazurio/platform/launchpad/update-view";
import { useGT } from "gt-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { askLaunchpad, sayChanged } from "~/host/launchpad";
import { Icon } from "~/icons/Icon";
import { ask } from "./attempts";
import { Confirm } from "./Confirm";
import { useCopy } from "./copy";
import { SignIn } from "./SignIn";
import { type Begun, byApp, readStarted } from "./stepView";

type Shown =
  | Readonly<{ kind: "reading" | "form" | "saving" | "removing" }>
  /** Its settings could not be read; it can still be removed. */
  | Readonly<{ kind: "unread"; text: string }>
  | Readonly<{ kind: "done"; title: string; text: string }>
  | Readonly<{ kind: "sign-in"; begun: Begun; name: string }>;

const saveMs = 180_000;

/** An own MCP server: added, changed or removed. Its keys are typed here,
 * go to the Launchpad once and are nowhere else. */
export function ServerStep({
  id,
  mark,
}: Readonly<{ id: string | null; mark: ReactNode }>) {
  const gt = useGT();
  const copy = useCopy();
  const [form, setForm] = useState<CustomForm>(newCustomForm);
  const [shown, setShown] = useState<Shown>({
    kind: id === null ? "form" : "reading",
  });
  const [refusal, setRefusal] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each turn reads again
  useEffect(() => {
    if (id === null) return;
    let over = false;
    setShown({ kind: "reading" });
    void askLaunchpad(
      `/api/integrations/custom/server?id=${encodeURIComponent(id)}`,
    )
      .then((response) => response.json())
      .catch(() => null)
      .then((value: unknown) => {
        if (over) return;
        const settings = parseCustomSettings(value);
        if (settings === null) {
          const reason = (value as Readonly<{ reason?: unknown }> | null)
            ?.reason;
          return setShown({
            kind: "unread",
            text:
              reason === "account-unknown" || reason === "executor-unavailable"
                ? customRefusal(reason, copy)
                : copy.integrationsMcpLoadFailed,
          });
        }
        setForm(editCustomForm(settings));
        setShown({ kind: "form" });
      });
    return () => {
      over = true;
    };
  }, [turn]);

  const name = form.name.trim();
  const save = async () => {
    setRefusal(null);
    setShown({ kind: "saving" });
    try {
      const value = await ask(
        `/api/integrations/custom/${id === null ? "add" : "update"}`,
        {
          ...customBody(form),
          ...(form.type === "http" ? byApp(navigator.userAgent) : {}),
          return: "step",
        },
        AbortSignal.timeout(saveMs),
      );
      sayChanged();
      const answer = readStarted(value);
      if (answer.kind === "connected") {
        setShown({
          kind: "done",
          title: gt`The server is saved`,
          text: customSaved(form, copy),
        });
        // What was typed is no longer needed here.
        return setForm(newCustomForm());
      }
      if (answer.kind !== "refused")
        return setShown({ kind: "sign-in", begun: answer, name });
      const error = (value as Readonly<{ error?: unknown }> | null)?.error;
      setRefusal(
        customRefusal(
          answer.reason === "" ? error : answer.reason,
          copy,
          id === null ? "add" : "update",
          answer.provider,
        ),
      );
    } catch {
      setRefusal(
        gt`Lazurio did not answer, so what came of it is not known. Check the connections in Chat before you try again.`,
      );
    }
    setShown({ kind: "form" });
  };

  if (shown.kind === "sign-in")
    return (
      <SignIn
        place={{ kind: "server-again", id: shown.begun.app }}
        label={shown.name}
        mark={mark}
        begun={shown.begun}
      />
    );
  const removes = id !== null && (
    <Button
      variant="ghost-muted"
      onClick={() => setShown({ kind: "removing" })}
    >
      {gt`Remove the server…`}
    </Button>
  );
  const body = () => {
    switch (shown.kind) {
      case "reading":
        return <StepWaits>{copy.integrationsMcpLoading}</StepWaits>;
      case "unread":
        return (
          <>
            <p role="status">{shown.text}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setTurn(turn + 1)}>{gt`Try again`}</Button>
              {removes}
            </div>
          </>
        );
      case "done":
        return <StepDone>{shown.text}</StepDone>;
      case "removing":
        return (
          <Confirm
            action={copy.integrationsMcpRemove}
            run={async () => {
              const answer = (await ask("/api/integrations/custom/remove", {
                id,
                confirm: true,
              })) as Readonly<{ kind?: unknown; reason?: unknown }> | null;
              sayChanged();
              if (answer?.kind !== "removed")
                return answer?.reason === "account-unknown" ||
                  answer?.reason === "executor-unavailable"
                  ? customRefusal(answer.reason, copy)
                  : gt`The server could not be removed. Try again.`;
              setShown({
                kind: "done",
                title: gt`The server is removed`,
                text: gt`Agents no longer use its tools.`,
              });
              return null;
            }}
          >
            <p>{copy.integrationsMcpRemoveText}</p>
          </Confirm>
        );
      case "form":
      case "saving":
        return (
          <>
            <ServerForm
              form={form}
              change={setForm}
              saving={shown.kind === "saving"}
              refusal={refusal}
              save={() => void save()}
            />
            {shown.kind === "saving" ? null : removes}
          </>
        );
    }
  };
  return (
    <StepPage
      title={
        shown.kind === "done"
          ? shown.title
          : shown.kind === "removing"
            ? name === ""
              ? gt`Remove the server?`
              : fill(copy.integrationsMcpRemoveTitle, { name })
            : id === null
              ? copy.integrationsMcpPageTitle
              : copy.integrationsMcpEditTitle
      }
      mark={mark}
    >
      {body()}
    </StepPage>
  );
}

function Line({ id, line }: Readonly<{ id: string; line: FieldLine | null }>) {
  return (
    <p
      id={id}
      className={`text-xs leading-4.5 empty:hidden ${line?.kind === "error" ? "text-destructive-foreground" : "text-muted-foreground"}`}
    >
      {line?.text}
    </p>
  );
}

function ServerForm({
  form,
  change,
  saving,
  refusal,
  save,
}: Readonly<{
  form: CustomForm;
  change: (form: CustomForm) => void;
  saving: boolean;
  refusal: string | null;
  save: () => void;
}>) {
  const copy = useCopy();
  const id = useId();
  const view = customFormView(form, copy);
  const text = (
    field: FieldName,
    label: string,
    value: string,
    line: FieldLine | null,
    more: Readonly<{ placeholder?: string; secret?: boolean }> = {},
  ) => (
    <div className="grid gap-2">
      <Label htmlFor={`${id}-${field}`}>{label}</Label>
      <Input
        id={`${id}-${field}`}
        type={more.secret ? "password" : "text"}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={more.placeholder}
        aria-invalid={line?.kind === "error"}
        aria-describedby={`${id}-${field}-line`}
        onChange={(event) => change(withField(form, field, event.target.value))}
      />
      <Line id={`${id}-${field}-line`} line={line} />
    </div>
  );
  const remove = (label: string, run: () => void) => (
    <Button
      type="button"
      variant="ghost-muted"
      size="icon"
      aria-label={label}
      title={label}
      onClick={run}
    >
      <Icon name="close" />
    </Button>
  );
  const add = (label: string, list: RowList) => (
    <Button
      type="button"
      variant="ghost-muted"
      size="sm"
      className="justify-self-start"
      onClick={() => change(addRow(form, list))}
    >
      <Icon name="plus" />
      {label}
    </Button>
  );
  const keys = (list: KeyList) => {
    const environment = list === "env";
    const title = environment
      ? copy.integrationsMcpEnv
      : copy.integrationsMcpHeaders;
    const rows = environment ? form.stdio.env : form.http.headers;
    return (
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-medium text-sm">{title}</legend>
        {rows.map((row, index) => {
          const said = view[list][index];
          const line = said?.name ?? said?.value ?? null;
          const named = `${title} ${index + 1}`;
          const field = `${id}-${list}-${index}`;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a row is its place in the form
            <div key={index} className="grid gap-1.5">
              <div className="flex gap-1.5">
                <Input
                  aria-label={`${named}: ${copy.integrationsMcpKey}`}
                  aria-invalid={said?.name?.kind === "error"}
                  aria-describedby={field}
                  placeholder={copy.integrationsMcpKey}
                  autoComplete="off"
                  spellCheck={false}
                  value={row.name}
                  onChange={(event) =>
                    change(
                      withKey(form, list, index, "name", event.target.value),
                    )
                  }
                />
                <Input
                  type="password"
                  aria-label={`${named}: ${copy.integrationsMcpValue}`}
                  aria-invalid={said?.value?.kind === "error"}
                  aria-describedby={field}
                  placeholder={said?.placeholder}
                  autoComplete="off"
                  value={row.value}
                  onChange={(event) =>
                    change(
                      withKey(form, list, index, "value", event.target.value),
                    )
                  }
                />
                {remove(
                  environment
                    ? copy.integrationsMcpRemoveEnv
                    : copy.integrationsMcpRemoveHeader,
                  () => change(removeRow(form, list, index)),
                )}
              </div>
              <Line id={field} line={line} />
            </div>
          );
        })}
        {add(
          environment
            ? copy.integrationsMcpAddEnv
            : copy.integrationsMcpAddHeader,
          list,
        )}
      </fieldset>
    );
  };
  return (
    <form
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        if (view.canSave && !saving) save();
      }}
    >
      <fieldset disabled={saving} className="grid min-w-0 gap-5">
        {text("name", copy.integrationsMcpName, form.name, view.name, {
          placeholder: copy.integrationsMcpNamePlaceholder,
        })}
        {form.id === null ? (
          <div className="grid gap-2">
            <span id={`${id}-type`} className="font-medium text-sm">
              {copy.integrationsMcpType}
            </span>
            <ToggleGroup
              aria-labelledby={`${id}-type`}
              value={[form.type]}
              onValueChange={([type]) => {
                if (type === "http" || type === "stdio")
                  change(withType(form, type));
              }}
            >
              <Toggle value="http">Streamable HTTP</Toggle>
              <Toggle value="stdio">STDIO</Toggle>
            </ToggleGroup>
          </div>
        ) : null}
        {form.type === "http" ? (
          <>
            {text("url", copy.integrationsMcpUrl, form.http.url, view.url, {
              placeholder: "https://mcp.example.com/mcp",
            })}
            <div className="grid gap-1">
              {text(
                "bearer",
                copy.integrationsMcpBearer,
                form.http.bearer,
                view.bearer,
                { placeholder: view.bearerPlaceholder, secret: true },
              )}
              {form.http.bearerStored ? (
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => change(withoutStoredBearer(form))}
                >
                  {copy.integrationsMcpRemoveBearer}
                </Button>
              ) : null}
            </div>
            {keys("headers")}
          </>
        ) : (
          <>
            {text(
              "command",
              copy.integrationsMcpCommand,
              form.stdio.command,
              view.command,
            )}
            <fieldset className="grid gap-2">
              <legend className="mb-2 font-medium text-sm">
                {copy.integrationsMcpArgs}
              </legend>
              {form.stdio.args.map((arg, index) => {
                const line = view.args[index] ?? null;
                const field = `${id}-arg-${index}`;
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a row is its place in the form
                  <div key={index} className="grid gap-1.5">
                    <div className="flex gap-1.5">
                      <Input
                        aria-label={`${copy.integrationsMcpArgs} ${index + 1}`}
                        aria-invalid={line?.kind === "error"}
                        aria-describedby={field}
                        autoComplete="off"
                        spellCheck={false}
                        value={arg}
                        onChange={(event) =>
                          change(withArg(form, index, event.target.value))
                        }
                      />
                      {remove(copy.integrationsMcpRemoveArg, () =>
                        change(removeRow(form, "args", index)),
                      )}
                    </div>
                    <Line id={field} line={line} />
                  </div>
                );
              })}
              {add(copy.integrationsMcpAddArg, "args")}
            </fieldset>
            {keys("env")}
            {text("cwd", copy.integrationsMcpCwd, form.stdio.cwd, view.cwd, {
              placeholder: "~/code",
            })}
          </>
        )}
        <p role="alert" className="text-destructive-foreground empty:hidden">
          {refusal}
        </p>
        <Button
          type="submit"
          disabled={!view.canSave}
          className="justify-self-start"
        >
          {saving ? copy.integrationsMcpSaving : copy.integrationsMcpSave}
        </Button>
      </fieldset>
    </form>
  );
}
