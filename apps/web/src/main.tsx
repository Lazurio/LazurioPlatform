import "./i18n/initializeI18n";
import { bootElementId, parseBoot } from "@lazurio/platform/launchpad/boot";
import {
  screenHostOrigins,
  screenNames,
  screenPagePath,
  stepNames,
  stepPagePath,
} from "@lazurio/platform/shell/screen-protocol";
import { GTProvider, setLocale } from "gt-react";
import { type ComponentType, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { connectHost, leaveToHost } from "~/host/host";
import { dressStep } from "~/host/step";
import { AppAtomRegistryProvider } from "~/rpc/atomRegistry";
import { screens } from "~/screens/screens";
import { steps } from "~/screens/steps";

const name = screenNames.find(
  (each) => screenPagePath(each) === location.pathname,
);

const step = stepNames.find((each) => stepPagePath(each) === location.pathname);

const readBoot = () =>
  parseBoot(document.getElementById(bootElementId)?.textContent);

function render(Shown: ComponentType, failed: () => void) {
  createRoot(document.getElementById("root") as HTMLElement, {
    onUncaughtError: (error) => {
      console.error(error);
      failed();
    },
  }).render(
    <StrictMode>
      <GTProvider>
        <AppAtomRegistryProvider>
          <Shown />
        </AppAtomRegistryProvider>
      </GTProvider>
    </StrictMode>,
  );
}

/** Where a tab opened on a screen alone goes: Apps to its page in Chat, for
 * the Dashboard comes back to it; the others to the Launchpad's own page. */
function pageOf(name: keyof typeof screens): string {
  const { page, chat } = screens[name];
  const [origin] = screenHostOrigins(
    readBoot()?.shell ?? null,
    location.origin,
  );
  return chat === undefined || origin === undefined ? page : origin + chat;
}

async function start(screen: (typeof screens)[keyof typeof screens]) {
  const boot = readBoot();
  // Chat hears the page is ready once there is a screen to draw: a file that
  // does not come is then said by the element, like a page that does not.
  const { default: Screen } = await screen.load();
  const spoken = Promise.withResolvers<void>();
  connectHost(boot?.shell ?? null, (lang) => {
    const set = setLocale(lang).then(undefined, (error) =>
      console.warn("The language did not load", lang, error),
    );
    void set.then(spoken.resolve);
    return set;
  });
  await spoken.promise;
  render(Screen, leaveToHost);
}

// A step page has a tab of its own, so nobody but itself says what failed.
async function take(name: (typeof stepNames)[number]) {
  const lang = dressStep(readBoot()?.locale ?? null);
  const failed = () => {
    document.body.textContent =
      lang === "cs"
        ? "Stránku se nepodařilo načíst. Zavřete ji a zkuste to v Chatu znovu."
        : "The page did not load. Close it and try again in Chat.";
  };
  try {
    const [{ default: Step }] = await Promise.all([
      steps[name](),
      setLocale(lang),
    ]);
    render(Step, failed);
  } catch (error) {
    console.error(error);
    failed();
  }
}

if (step !== undefined) {
  if (window.parent === window) void take(step);
} else if (name !== undefined) {
  if (window.parent === window) location.replace(pageOf(name));
  else
    start(screens[name]).catch((error) => {
      console.error(error);
      leaveToHost();
    });
}
