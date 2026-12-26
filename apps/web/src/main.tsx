import "./i18n/initializeI18n";
import "./styles.css";
import { bootElementId, parseBoot } from "@lazurio/platform/launchpad/boot";
import {
  screenNames,
  screenPagePath,
} from "@lazurio/platform/shell/screen-protocol";
import { GTProvider, setLocale } from "gt-react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { connectHost, leaveToHost } from "~/host/host";
import { AppAtomRegistryProvider } from "~/rpc/atomRegistry";
import { screens } from "~/screens/screens";

const name = screenNames.find(
  (each) => screenPagePath(each) === location.pathname,
);

async function start(screen: (typeof screens)[keyof typeof screens]) {
  const boot = parseBoot(document.getElementById(bootElementId)?.textContent);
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
  createRoot(document.getElementById("root") as HTMLElement, {
    onUncaughtError: (error) => {
      console.error(error);
      leaveToHost();
    },
  }).render(
    <StrictMode>
      <GTProvider>
        <AppAtomRegistryProvider>
          <Screen />
        </AppAtomRegistryProvider>
      </GTProvider>
    </StrictMode>,
  );
}

if (name !== undefined) {
  if (window.parent === window) location.replace(screens[name].page);
  else
    start(screens[name]).catch((error) => {
      console.error(error);
      leaveToHost();
    });
}
