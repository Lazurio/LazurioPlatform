import { integrationsCatalog } from "@lazurio/platform/integrations/catalog";
import { parseCustomSettings } from "@lazurio/platform/launchpad/custom-server-form";
import { useGT, useLocale } from "gt-react";
import { type ReactNode, useEffect, useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { askLaunchpad } from "~/host/launchpad";
import { catalogOf, type Entry } from "../connectionsView";
import { ServiceMark } from "../ServiceMark";
import { ApplicationStep } from "./ApplicationStep";
import { ComposioSignIn } from "./ComposioSignIn";
import { LeaveStep } from "./LeaveStep";
import { ServerStep } from "./ServerStep";
import { readTrip, SignIn } from "./SignIn";
import { stepPlace } from "./stepView";
import { ToolStep } from "./ToolStep";

/** The step page of Connections: `at` says which step. */
export default function ConnectionsStep() {
  const gt = useGT();
  const locale = useLocale() === "cs" ? "cs" : "en";
  const place = stepPlace(new URLSearchParams(location.search).get("at"));
  const mark = (
    kind: Entry["kind"],
    name: string,
    icon?: Parameters<typeof ServiceMark>[0]["entry"]["icon"],
  ): ReactNode => (
    <ServiceMark
      entry={{ kind, name, icon }}
      className="size-10 rounded-[0.625rem]"
    />
  );
  const ofApp = (id: string, name?: string) => {
    const entry = catalogOf(id);
    const label = entry?.name[locale] ?? name ?? id;
    return { label, mark: mark("app", label, entry?.icon) };
  };
  if (place === null)
    return (
      <StepPage title={gt`There is nothing to do here`}>
        <p>{gt`This address leads to no step. Go back to Chat and start from Integrations.`}</p>
      </StepPage>
    );
  switch (place.kind) {
    case "composio":
      return <ComposioAlone mark={mark("composio", "Composio")} />;
    case "tool": {
      const { tool } = place;
      if (tool === "composio")
        return (
          <ToolStep
            tool={tool}
            label="Composio"
            mark={mark("composio", "Composio")}
          />
        );
      const app = integrationsCatalog.apps.find((each) => each.tool === tool);
      return <ToolStep tool={tool} {...ofApp(app?.id ?? tool)} />;
    }
    case "server":
      return <ServerStep id={place.id} mark={mark("server", "MCP")} />;
    case "server-again":
      return <ServerAgain id={place.id} mark={mark("server", "MCP")} />;
    case "leave":
      return (
        <LeaveStep
          place={place}
          label={catalogOf(place.app)?.name[locale] ?? null}
          mark={(name) => ofApp(place.app, name).mark}
        />
      );
    case "application-leave":
      return (
        <LeaveStep
          place={place}
          label={null}
          mark={(name) => mark("application", name)}
        />
      );
    case "application":
      return (
        <ApplicationStep
          place={place}
          mark={(name) => mark("application", name)}
        />
      );
    default:
      return (
        <SignIn
          place={place}
          {...ofApp(
            place.app,
            place.kind === "done" ? readTrip(place.app)?.label : undefined,
          )}
        />
      );
  }
}

function ComposioAlone({ mark }: Readonly<{ mark: ReactNode }>) {
  const gt = useGT();
  const [done, setDone] = useState(false);
  return (
    <StepPage
      title={done ? gt`Composio is connected` : gt`Connect Composio`}
      mark={mark}
    >
      {done ? (
        <StepDone>{gt`Now you can connect apps through it.`}</StepDone>
      ) : (
        <ComposioSignIn app={null} done={() => setDone(true)} />
      )}
    </StepPage>
  );
}

/** Signs an own server in again, under the name the person gave it. One with
 * keys has no sign-in: its form is where they are given again. */
function ServerAgain({ id, mark }: Readonly<{ id: string; mark: ReactNode }>) {
  const gt = useGT();
  const [found, setFound] = useState<
    Readonly<{ name: string; keys: boolean }> | "reading"
  >("reading");
  useEffect(() => {
    void askLaunchpad(
      `/api/integrations/custom/server?id=${encodeURIComponent(id)}`,
    )
      .then((response) => response.json())
      .catch(() => null)
      .then((value) => {
        const settings = parseCustomSettings(value);
        setFound({
          // Without its name the sign-in says itself what is wrong.
          name: settings?.name ?? id,
          keys:
            settings !== null &&
            (settings.type === "stdio" ||
              settings.bearer ||
              settings.headers.length > 0),
        });
      });
  }, [id]);
  if (found === "reading")
    return (
      <StepPage title={gt`Sign in again`} mark={mark}>
        <StepWaits>{gt`Reading the connections…`}</StepWaits>
      </StepPage>
    );
  return found.keys ? (
    <ServerStep id={id} mark={mark} />
  ) : (
    <SignIn
      place={{ kind: "server-again", id }}
      label={found.name}
      mark={mark}
    />
  );
}
