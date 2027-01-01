import { useGT } from "gt-react";
import type { AccountShown, Entry, Field } from "./connectionsView";

// What the screen says of an entry, the same in the list and on its own page.

/** The names of the fields: whole over a group, short in the line of them. */
export function useFieldNames(): Readonly<
  Record<"whole" | "short", Readonly<Record<Field, string>>>
> {
  const gt = useGT();
  const whole: Readonly<Record<Field, string>> = {
    applications: gt`Your Organization's Applications`,
    mail: gt`Mail and calendar`,
    chat: gt`Communication`,
    docs: gt`Documents and files`,
    projects: gt`Projects and tasks`,
    crm: gt`Sales and CRM`,
    dev: gt`Development`,
    marketing: gt`Marketing`,
    finance: gt`Finance`,
    other: gt`Other`,
    custom: gt`Your own MCP servers`,
  };
  return {
    whole,
    short: {
      ...whole,
      applications: gt`Organization`,
      mail: gt`Mail`,
      docs: gt`Documents`,
      projects: gt`Projects`,
      crm: gt`Sales`,
      custom: gt`Your own`,
    },
  };
}

export type Tone = "good" | "warning" | "bad" | "quiet";
export type Said = Readonly<{ text: string; tone: Tone }>;

/** An account's name and how it stands. */
export function useAccountWords(): (account: AccountShown) => Said {
  const gt = useGT();
  return ({ label, state }) => {
    const name = label ?? gt`Account without a name`;
    switch (state) {
      case "connected":
        return { text: name, tone: "good" };
      case "expired":
        return { text: gt`${{ name }} · sign-in expired`, tone: "warning" };
      case "pending":
        return {
          text: gt`${{ name }} · sign-in not finished`,
          tone: "warning",
        };
      case "failed":
        return { text: gt`${{ name }} · does not work`, tone: "bad" };
      case "unknown":
        return {
          text: gt`${{ name }} · cannot be verified now`,
          tone: "quiet",
        };
      case "spare":
        return { text: gt`${{ name }} · extra, not used`, tone: "quiet" };
    }
  };
}

/** The line under the name of an entry without an account to show. */
export function useEntryWords(): (entry: Entry) => Said | null {
  const gt = useGT();
  const quiet = (text: string): Said => ({ text, tone: "quiet" });
  const unknown = quiet(gt`Cannot be verified now`);
  return (entry) => {
    switch (entry.kind) {
      case "app": {
        const { path } = entry;
        if (entry.standing === "unknown") return unknown;
        if (entry.standing === "connected")
          return {
            text:
              path.path === "tool"
                ? gt`Connected with the tool ${{ tool: path.tool }}`
                : gt`Connected`,
            tone: "good",
          };
        if (entry.step === "tools")
          return quiet(
            entry.harness
              ? gt`An agent connects it in Claude Code or Codex.`
              : gt`Composio is connected, but agents do not use it: it is off in the tools.`,
          );
        if (entry.step === "connect" || path.path !== null)
          return entry.about === null ? null : quiet(entry.about);
        if (entry.harness)
          return quiet(gt`An agent connects it in Claude Code or Codex.`);
        if (path.missing === "company-app")
          return quiet(
            path.provider === "google"
              ? gt`Google's company app is not set up yet.`
              : path.provider === "microsoft"
                ? gt`Microsoft's company app is not set up yet.`
                : gt`Its company app is not set up yet.`,
          );
        return quiet(
          path.missing === "composio"
            ? gt`It connects through Composio, which is off here.`
            : gt`It cannot be connected here.`,
        );
      }
      case "application":
        switch (entry.state) {
          case "active":
            return { text: gt`Connected`, tone: "good" };
          case "expired":
            return { text: gt`Sign-in expired`, tone: "warning" };
          case "pending":
            return { text: gt`Sign-in not finished`, tone: "warning" };
          case "unknown":
            return unknown;
          case "unsupported":
            return quiet(gt`Agents cannot be connected to it now.`);
          case "off":
            return quiet(gt`Agents do not use it yet.`);
        }
        break;
      case "server": {
        const { server } = entry;
        switch (server.state) {
          case "connected":
          case "ready":
            // Signed in without a lasting sign-in: it works, and will end.
            if (entry.reconnect)
              return {
                text: gt`Connected, but the sign-in will expire`,
                tone: "warning",
              };
            return {
              text:
                server.tools === null
                  ? gt`Added`
                  : gt`Connected · tools: ${{ count: server.tools }}`,
              tone: "good",
            };
          case "pending":
            return { text: gt`Starting…`, tone: "warning" };
          case "unconnected":
            return { text: gt`Not connected`, tone: "warning" };
          case "expired":
            if (server.lasting !== null)
              return { text: gt`Sign-in expired`, tone: "warning" };
            return { text: gt`It could not be started`, tone: "bad" };
          case "failed":
            return { text: gt`It could not be started`, tone: "bad" };
        }
        break;
      }
      case "composio":
        switch (entry.state) {
          case "ready":
            return entry.update
              ? {
                  text: gt`Connected. Update it, so that accounts can be disconnected here.`,
                  tone: "good",
                }
              : { text: gt`Connected`, tone: "good" };
          case "organization":
            return {
              text: gt`It does not work in the organization of this Environment.`,
              tone: "warning",
            };
          case "off":
            return {
              text: gt`Connected, but agents do not use it: it is off in the tools.`,
              tone: "warning",
            };
          case "unreadable":
            return unknown;
          case "lapsed":
            return {
              text: gt`The sign-in to Composio is no longer valid, so the apps that go through it do not work here. They stay connected in Composio; sign in again.`,
              tone: "warning",
            };
          case "signed-out":
            return quiet(
              gt`A service through which you connect further apps, such as Outlook, Slack or Trello.`,
            );
          case "not-allowed":
            return quiet(
              gt`A service for further apps, such as Outlook, Slack or Trello. It is off here.`,
            );
        }
    }
  };
}
