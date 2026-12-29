import { useAtomValue } from "@effect/atom-react";
import {
  type ComponentType,
  lazy,
  type RefCallback,
  Suspense,
  useCallback,
  useRef,
} from "react";
import { Skeleton } from "~/components/ui/skeleton";
import { placeAtom } from "~/host/host";
import { appRoute } from "./appPlace";
import { newAppPlace } from "./newAppPlace";
import { Overview } from "./Overview";
import { Preferences, Skills, Vault } from "./Subpage";

/** A page of the screen. The name of a page the person went to takes the
 * focus, for the link that led there is gone. */
export type AppsPage = ComponentType<
  Readonly<{ titleRef: RefCallback<HTMLHeadingElement> }>
>;

const NewApp = lazy(() => import("./NewAppPage"));
const App = lazy(() => import("./AppPage"));

/** What each place shows; any other one, the overview. The templates, the
 * skills, the preferences and the vault stand in addresses people kept: the
 * first is a part of New app now, the others are in Settings. */
const pages: Readonly<Record<string, AppsPage>> = {
  templates: NewApp,
  new: NewApp,
  app: App,
  skills: Skills,
  preferences: Preferences,
  vault: Vault,
};

/** Apps: every application the person has here and what belongs to them,
 * over what the Launchpad knows (src/launchpad/apps-view.ts). */
export default function AppsScreen() {
  const at = useAtomValue(placeAtom);
  const before = useRef(at);
  const moved = useRef(false);
  if (before.current !== at) {
    moved.current = before.current !== null;
    before.current = at;
  }
  const titleRef = useCallback((title: HTMLHeadingElement | null) => {
    if (moved.current) title?.focus();
  }, []);

  if (at === null) return null;
  const page =
    newAppPlace(at) !== null
      ? "new"
      : appRoute(at) !== null
        ? "app"
        : at.startsWith("skills/")
          ? "skills"
          : at;
  const Shown = Object.hasOwn(pages, page) ? pages[page] : undefined;
  return (
    <Suspense fallback={<Skeleton className="m-6 h-9 w-60 animate-late" />}>
      {Shown === undefined ? (
        <Overview titleRef={titleRef} />
      ) : (
        <Shown titleRef={titleRef} />
      )}
    </Suspense>
  );
}
