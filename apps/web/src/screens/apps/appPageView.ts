import type { CatalogStatus } from "@lazurio/platform/launchpad/catalog-view";
import type { ModuleStatusView } from "@lazurio/platform/launchpad/module-view";
import type {
  ModuleAnswer,
  ModuleBlocked,
} from "@lazurio/platform/modules/module-operations";
import type { CatalogModule } from "@lazurio/platform/organizations/catalog";

/** The version an app's own title ends with; its card leaves it out. */
export const titleVersion = (module: CatalogModule): string | null =>
  /\s(v\d+)$/i.exec(module.display?.title ?? "")?.[1] ?? null;

/** What a built app serves, or would once it runs; null for an app that is
 * not built. */
export function appBuild(
  status: ModuleAnswer | ModuleBlocked | null,
): Readonly<{ commit: string; at: string | null }> | null {
  const { served = null, current = null } = status?.build ?? {};
  const shown = served ?? current;
  return shown === null
    ? null
    : {
        commit: shown.commit.slice(0, 7),
        at: current?.key === shown.key ? current.at : null,
      };
}

/** What is wrong with an app, in the words an agent is given; null for one
 * that only runs or stands. `refused` is a start or a stop that was not
 * done, `blocked` why the Environment cannot run the app at all. */
export function appProblem(
  view: ModuleStatusView | null,
  refused: string | null,
  blocked: CatalogStatus | null,
): string | null {
  const said = [
    blocked?.text,
    refused,
    view?.dot === "failed" || view?.code != null ? view.text : null,
    view?.noLink,
    view?.buildNote,
    view?.syncNote,
  ].filter((each) => each != null);
  return said.length === 0 ? null : [...new Set(said)].join(" ");
}
