import { launchpadStrip } from "../browser/contract/pure";
import type { ModuleAnswer, ModuleBlocked } from "../modules/module-operations";
import type {
  Catalog,
  CatalogGuestModule,
  CatalogModule,
  CatalogOrganization,
  CatalogRepository,
} from "../organizations/catalog";
import { catalogOrganizationKey } from "../organizations/catalog-selection";
import type {
  AccountApplication,
  AccountSharedApplication,
} from "../shell/contract";
import { icon } from "../shell/icons";
import { initialsOf, type SwitchTab } from "../shell/view";
import {
  type AccessLine,
  accessLine,
  addedNames,
  parseAccessCheck,
  removedNames,
  shownModules,
} from "./access-check";
import {
  type Account,
  type AccountFavourites,
  createAccountFavourites,
  type OpenApps,
} from "./account";
import { appLinkTarget, startThenOpen } from "./app-opening";
import {
  type AppsHomePart,
  type AppsSection,
  type AppsSharedSection,
  type AppsTab,
  type AppsTile,
  appsHeading,
  appsHomeParts,
  appsScope,
  appsScopes,
  appsSectionHead,
  appsSpaceOf,
  favoriteTiles,
  groupDashboardSlug,
  guestLook,
  guestName,
  moduleAccessTarget,
  moduleDescription,
  moduleName,
  moduleStone,
  type NewModuleOffer,
  type PersonalStart,
  type SharedApplicationTile,
  type ShareHere,
  type ShareInput,
  sharedApplicationsSection,
  shareTarget,
  type TileApplications,
  type TileTarget,
  tileShareTarget,
  tileTarget,
  workspaceTabsTarget,
} from "./apps-view";
import {
  type CatalogFact,
  type CatalogGroupEntry,
  type CatalogStatus,
  catalogSelection,
  catalogStatus,
  guestFacts,
  moduleFacts,
  moduleRoute,
  organizationName,
  organizationRoute,
  parseCatalog,
  personalspaceRereadMs,
  repositoryFacts,
  routeOrganization,
  serviceFacts,
  servicePageOf,
  servicePages,
  servicesText,
} from "./catalog-view";
import type { PublicEntry } from "./chat";
import type { PromptLink } from "./chat-view";
import { favoritesKey, parseFavorites, toggleFavorite } from "./favorites";
import type { SetupAction, SetupLine } from "./first-run";
import type { MessageKey } from "./messages";
import {
  type LifecycleState,
  lifecycleShown,
  type RefusedOpen,
} from "./module-lifecycle-state";
import {
  moduleLink,
  moduleResultMessage,
  moduleSettling,
  moduleStatusView,
  offersDevelopment,
  parseModuleResult,
} from "./module-view";
import { createOwnerAnswers } from "./owner-answer";
import type { ReleaseTarget } from "./release-dialog";
import { type PageRoute, servicePath, settingsPath } from "./routes";

type Copy = Readonly<Record<MessageKey, string>>;

/** The prompt "+ Nový modul" hands to Chat: its id and the Organization's
 * GitHub login for the link (Lazurio/t3code#35), its text for the
 * clipboard. */
export type NewModulePrompt = PromptLink & Readonly<{ text: string }>;

/** What "+ Nový modul" did: Chat opened with the prompt in its composer,
 * the prompt went to the clipboard, neither, or no AI is connected yet and
 * Začínáme's AI step opened instead (root decision 0201 point 3). */
export type NewModuleOutcome = "handed-over" | "copied" | "failed" | "needs-ai";

/** The current Environment as the Apps home names it under the
 * Organization: its name by what it is for and its kind's icon. */
export type HomeEnvironment = Readonly<{
  name: string;
  icon: "laptop" | "user" | "users" | "bot";
}>;

// The Apps home of the Lazurio shell (decision F36 and its addendum of
// 2026-10-04): the left column holds "Všechny moduly", "Soubory", your
// favourite modules and, at its foot, the Marketplace; no module list and no
// search. The main view names the Organization and, under it, the
// Environment, then the sections Workspace (every module) and
// Productionspace (production repositories, read-only, decision F32's final
// addendum) as pills with counts over grids of clean tiles: stone, name, a
// short description, a star when favourite. A tile opens the module's app
// where the person's account says (root decision 0185 S18; a new tab without
// the account): hosted on the module's own origin, where the gateway starts
// it; locally through the lifecycle (start, then open the link it reports). A
// module without an app, one that cannot start and a repository only say so
// in a short message. The "⋯" menu at a tile's top right stars it, leads to
// the module's overview (a repository's GitHub page), which carries the
// module lifecycle (slice P5) over `/api/modules/<org>/<module>/…`, the same
// core as `lazurio module`, and for Organization Owners and Module
// Maintainers to the module's access in the Organization's Dashboard (S15). Favourites
// are the account's (S12) when it can be read, else this browser's. Where this
// Environment's GitHub identity is an Organization Owner, Workspace
// ends with "+ Nový modul", muted for an Organization Member, and Zkontrolovat přístupy runs
// the Organization's synchronization now. In the personal space its holder sees, "Co
// dalšího tu můžete dělat" follows everything else: links into Chat,
// Automate, Integrace and Soubory (root decision 0185's addendum of
// 2026-10-13). In Služby serveru, and in the personal space of a Personal
// Environment with its own AI pool (root decision 0181, addendum of
// 2026-11-05), a service repository's tile opens its
// service's page in the right panel, and its menu leads to its own page
// (root decision 0209 point 6, decision F32's addendum of 2026-10-24).
// Teams are shown nowhere (decision F32). Every value from the server is
// drawn with textContent.
export function createCatalogPanel(
  options: Readonly<{
    post: (
      path: string,
      body: unknown,
    ) => Promise<{ value: unknown; ok: boolean }>;
    /** A read-only GET with the page's credential. */
    get: (path: string) => Promise<{ value: unknown; ok: boolean }>;
    copy: () => Copy;
    /** The line until the Environment is usable (first-run.ts), or null. */
    setupLine: () => SetupLine | null;
    /** A button of that line: a start request for Settings, which the page
     * takes on arrival, or "Vyřešit v Chatu". */
    setupAction: (action: SetupAction) => void;
    /** The route now shown. */
    route: () => PageRoute;
    /** Moves the page to a route path (history push, focus on its head). */
    navigate: (path: string) => void;
    /** The catalog changed: names in the heading may have changed. */
    loaded: () => void;
    /** The recorded hosted entry, or null on a workstation. */
    entry: () => PublicEntry | null;
    /** The avatar of an Organization slug, as the shell document names it. */
    avatar: (slug: string) => string | null;
    /** The current Environment's name and icon, once the shell document is
     * read. */
    environment: () => HomeEnvironment | null;
    /** The Organization (or `personal`) the Apps home now shows: the shell
     * marks it as the space you are in. Null: not known here (an
     * Organization the Folder cannot read); the shell takes this
     * Environment's own space. */
    space: (space: string | null) => void;
    /** "+ Nový modul": opens its dialog (new-module-dialog.ts) for the offer
     * of this tile, the focus going back to `from`. */
    newModule: (offer: NewModuleOffer, from: HTMLElement) => void;
    /** "Povolit vydání" / "Požádat o vydání": opens its dialog
     * (release-dialog.ts), the focus going back to `from`. */
    release: (target: ReleaseTarget, from: HTMLElement) => void;
    /** Whether Zkontrolovat přístupy runs here: not in a Team Environment,
     * where a synchronization clones nothing, nor on a public one. */
    checksAccess: () => boolean;
    /** Reads the person's account once (account.ts): null when it is
     * unavailable. */
    readAccount: () => Promise<Account | null>;
    /** One write of the account; resolves whether it was taken. */
    writeAccount: (method: "PUT" | "DELETE", path: string) => Promise<boolean>;
    /** The Dashboard page of an Organization slug, as the shell document
     * names it, or null. */
    dashboard: (slug: string) => string | null;
    /** This Environment as the shell document names it (its current
     * Environment), for "Zpřístupnit kolegům" and to leave its own
     * applications out of the shared ones; null until it is read. */
    here: () => ShareHere | null;
    /** The switch Chat · Apps · Automate of this Environment as the column
     * head draws it (`switchTabs`), for the personal space's starts; empty
     * until the shell document is read. */
    tabs: () => readonly SwitchTab[];
    /** The GitHub login of the personal space's verified holder: the
     * `present` personalspace item of `GET /api/content` (#186), read once
     * the page is idle; null until then and where there is none. Only it
     * gets the personal space's "+ Nový modul" (root decision 0185's
     * addendum of 2026-10-13). */
    holder: () => string | null;
    /** The catalog the page already carries (its boot document, F36's
     * addendum of 2026-10-08): drawn at once, without a first read. */
    catalog?: Catalog | null;
    /** Opens the right panel on one remote tab by its view (the panel's
     * `showView`): false where no panel is offered. A service's page shows
     * there (root decision 0209 point 6). */
    showView: (view: string) => boolean;
  }>,
) {
  const find = <T extends HTMLElement>(selector: string): T => {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error("Missing catalog UI");
    return element;
  };
  const home = find<HTMLAnchorElement>("#catalog-home");
  const favoritesBox = find<HTMLDivElement>("#catalog-favorites");
  const head = find<HTMLElement>("#catalog-head");
  const headName = find<HTMLDivElement>("#catalog-head-name");
  // The "?" right after the heading (decision F56's addendum of
  // 2026-10-18): ui.ts says what it plays and whether it shows; the head
  // keeps it beside the heading it draws.
  const help = document.querySelector<HTMLButtonElement>("#catalog-help");
  const body = find<HTMLDivElement>("#catalog-body");
  const status = find<HTMLParagraphElement>("#catalog-status");
  const toastRegion = find<HTMLDivElement>("#toast");
  let catalog: Catalog | null = options.catalog ?? null;
  let state: "loading" | "loaded" | "failed" =
    catalog === null ? "loading" : "loaded";
  // A sentence about the last tile opened on a workstation (starting,
  // failed), shown in the status line until the next move.
  let notice: string | null = null;
  // Zkontrolovat přístupy: the page it runs on, whether it still runs and
  // what its line says, until the page moves on.
  let access: Readonly<{
    page: string;
    busy: boolean;
    line: AccessLine;
  }> | null = null;
  // Whether this Environment's GitHub identity is an Organization Owner, by
  // the Organization's route key: read once per page, never assumed.
  // The Organization Owner answers this page holds (owner-answer.ts); a catalog read
  // drops them all.
  const owners = createOwnerAnswers();
  // Whether it is an active Organization Member and no Organization Owner,
  // from the same answer:
  // the muted "+ Nový modul" (F36's addendum of 2026-11-05).
  const members = createOwnerAnswers();
  // Whether it may maintain a module's repository (a Module Maintainer's
  // "Přístup k modulu"), by the Organization's route key and the module id: asked only
  // when the person reaches for a module's menu, never for every tile.
  const maintainers = createOwnerAnswers();
  // The person's account (root decision 0185 S12, S18): undefined until it
  // is read once, null when it is unavailable (today's behaviour stays:
  // favourites in this browser, apps in a new tab). With it, who is at the
  // browser (for "Zpřístupnit kolegům") and the applications colleagues
  // made available to them (decision 0231), null where the document is not
  // valid as a whole.
  let account:
    | Readonly<{
        openApps: OpenApps;
        favourites: AccountFavourites;
        login: string | null;
        sharedApplications: readonly AccountSharedApplication[] | null;
        applications: readonly AccountApplication[];
      }>
    | null
    | undefined;
  void options
    .readAccount()
    .then((value) => {
      account =
        value === null
          ? null
          : {
              openApps: value.openApps,
              favourites: createAccountFavourites(
                value.favourites,
                options.writeAccount,
              ),
              login: value.login,
              sharedApplications: value.sharedApplications,
              applications: value.applications,
            };
    })
    .catch(() => {
      account = null;
    })
    .finally(() => render());
  const openMode = (): OpenApps => account?.openApps ?? "tab";
  // The Applications the person may open (decision 0249), matched with this
  // group's Module tiles by its Dashboard slug; none until the account is read.
  const tileApplications = (group: CatalogGroupEntry): TileApplications => ({
    slug: account ? groupDashboardSlug(group, options.dashboard) : null,
    list: account?.applications ?? [],
  });
  // "Zpřístupnit kolegům" (decision 0231): what shareTarget needs besides
  // the Module and its page here, where the Dashboard leads back.
  const shareInput = (): ShareInput => ({
    here: options.here(),
    viewer: account?.login ?? null,
    dashboard: options.dashboard,
  });
  let lifecycle: LifecycleState | null = null;
  // Why a tile's Open was refused, for the overview it then shows; taken once
  // (lifecycleShown).
  let refusedOpen: RefusedOpen | null = null;

  const element = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    content?: string,
  ): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  };
  const svg = (name: string, className = "icon") => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    node.setAttribute("class", className);
    node.setAttribute("aria-hidden", "true");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", `#i-${name}`);
    node.append(use);
    return node;
  };
  const routeLink = (href: string, className: string, content?: string) => {
    const link = element("a", className, content);
    link.href = href;
    link.dataset.route = "";
    return link;
  };
  const dot = (state: string) => {
    const mark = element("span", "dot");
    mark.dataset.state = state;
    mark.setAttribute("aria-hidden", "true");
    return mark;
  };
  const statusLine = (view: CatalogStatus) => {
    const line = element("p", "row-status catalog-status");
    line.dataset.state = view.state;
    line.append(dot(view.state === "ready" ? "ready" : "blocked"), view.text);
    if (view.code !== null) line.append(" ", element("code", "", view.code));
    return line;
  };
  // An Organization's mark: its GitHub avatar, or its initials when there
  // is none or it does not load; the Personalspace group's is round.
  const orgMark = (group: CatalogGroupEntry, className: string) => {
    const mark = element("span", className);
    const initials = () => mark.replaceChildren(initialsOf(group.name));
    const slug = group.organization.organization;
    const avatar =
      slug === null || group.sections === null ? null : options.avatar(slug);
    if (avatar === null) {
      initials();
      if (group.sections === null) mark.dataset.personal = "";
      return mark;
    }
    const image = element("img");
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.src = avatar;
    image.addEventListener("error", initials, { once: true });
    mark.append(image);
    return mark;
  };
  // A module's Lazurio stone (decision F36), or a repository's folder.
  const stoneImage = (src: string, size: number, className: string) => {
    const image = element("img", className);
    image.src = src;
    image.alt = "";
    image.width = size;
    image.height = size;
    image.decoding = "async";
    image.setAttribute("aria-hidden", "true");
    return image;
  };
  const tileMark = (tile: AppsTile, size: number) => {
    if (tile.kind === "module" || tile.kind === "guest")
      return stoneImage(
        tile.stone.src,
        size,
        size > 24 ? "tile-stone" : "menu-stone",
      );
    const mark = element("span", size > 24 ? "tile-mark" : "menu-mark");
    mark.append(svg("folder"));
    mark.setAttribute("aria-hidden", "true");
    return mark;
  };
  const scopeRoute = (value: Catalog, group: CatalogGroupEntry | null) =>
    group === null || group === appsScopes(value, options.copy())[0]
      ? "/"
      : (organizationRoute(value, group.organization) ?? "/");
  // An Organization's favourites belong to the person's account, keyed by
  // the Organization slug (S12), whenever the account can be read. The
  // Personalspace group, an Organization without a slug, and every group
  // while the account is unavailable keep them per Organization in this
  // browser (favorites.ts): never in the Folder, which a Team Environment
  // shares. Old browser favourites are not copied into the account.
  const scopeKey = (group: CatalogGroupEntry) =>
    group.sections === null
      ? "personalspace"
      : (group.organization.organization ?? group.organization.directory);
  const accountSlug = (group: CatalogGroupEntry) =>
    group.sections === null ? null : group.organization.organization;
  const favoritesPending = (group: CatalogGroupEntry) =>
    accountSlug(group) !== null && account === undefined;
  const favoritesOf = (group: CatalogGroupEntry): readonly string[] => {
    const slug = accountSlug(group);
    if (slug !== null && account === undefined) return [];
    if (slug !== null && account) return account.favourites.list(slug);
    try {
      return parseFavorites(
        localStorage.getItem(favoritesKey(scopeKey(group))),
      );
    } catch {
      return [];
    }
  };
  const toggle = async (group: CatalogGroupEntry, key: string) => {
    // A pending account is not a known empty list: never queue blind toggles.
    if (favoritesPending(group)) return;
    const slug = accountSlug(group);
    if (slug !== null && account) {
      // At once; once its writes are done the favourite shows what the
      // account holds, with a short message when the last click was not
      // taken (account.ts).
      const favourites = account.favourites;
      const written = favourites.toggle(slug, key);
      render();
      const shown = favourites.list(slug).join("\n");
      const taken = await written;
      if (!taken) say(options.copy().appsFavoriteFailed);
      if (!taken || favourites.list(slug).join("\n") !== shown) render();
      return;
    }
    try {
      localStorage.setItem(
        favoritesKey(scopeKey(group)),
        JSON.stringify(toggleFavorite(favoritesOf(group), key)),
      );
    } catch {}
    render();
  };

  // --- A short message at the foot of the page (the wireframe's toast) --
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function say(text: string) {
    clearTimeout(toastTimer);
    const toast = element("div", "toast");
    toast.append(svg("info"), text);
    toastRegion.replaceChildren(toast);
    toastTimer = setTimeout(() => toastRegion.replaceChildren(), 3500);
  }

  // --- Opening a module's app -------------------------------------------

  // Starts a workstation's app through the lifecycle: the link it reports
  // once healthy, or null. A refused start (`blocked`, such as a data mount
  // that could not be provided) ends at once, its reason kept for the
  // overview.
  async function started(
    target: Extract<TileTarget, { kind: "start" }>,
  ): Promise<string | null> {
    let result = parseModuleResult(
      (await options.post(target.start, {})).value,
    );
    if (result?.kind === "blocked") {
      refusedOpen = {
        key: target.status,
        message: moduleResultMessage(result, options.copy()),
        development: offersDevelopment(result),
      };
      return null;
    }
    for (let attempt = 0; attempt < 30; attempt++) {
      if (result?.kind === "module" && result.healthy)
        return moduleLink(result.runtime?.url);
      if (
        result === null ||
        (result.kind === "module" &&
          !moduleSettling(result) &&
          !result.outcome.endsWith("-pending"))
      )
        return null;
      await new Promise((done) => setTimeout(done, 1000));
      result = parseModuleResult((await options.get(target.status)).value);
    }
    return null;
  }

  // A workstation: start the app through the lifecycle, then open the link
  // it reports where the account says (app-opening.ts): in the tab opened at
  // the click (a tab opened later would be a blocked pop-up), or this window
  // once the start succeeded. Anything else closes that tab and shows the
  // overview, which says why.
  async function openLocal(
    target: Extract<TileTarget, { kind: "start" }>,
    name: string,
  ) {
    const copy = options.copy();
    const mode = openMode();
    notice = copy.appsStarting.replace("{name}", name);
    refusedOpen = null;
    render();
    const opened = await startThenOpen(mode, () => started(target), {
      open: () => {
        const tab = window.open("about:blank", "_blank");
        return tab === null
          ? null
          : {
              close: () => tab.close(),
              navigate: (href) => {
                tab.opener = null;
                tab.location.href = href;
              },
            };
      },
      assign: (href) => location.assign(href),
    });
    if (opened) {
      notice = null;
      if (mode === "tab") render();
      return;
    }
    notice = copy.appsStartFailed.replace("{name}", name);
    options.navigate(target.overview);
  }

  // A link that opens a module's app where the account says (a new tab,
  // or this window; never a frame): the module's own origin hosted; locally
  // a plain click starts it first (without the script the link is the
  // overview).
  function openLink(
    target: Extract<
      TileTarget,
      { kind: "hosted" } | { kind: "start" } | { kind: "application" }
    >,
    name: string,
    className: string,
  ): HTMLAnchorElement {
    const copy = options.copy();
    const link = element("a", className);
    // A Module's Application (decision 0249) is no app of this Environment:
    // it always opens in a new tab, without a frame (decision 0248).
    if (target.kind === "application") {
      link.title = copy.appsOpenApplicationNamed.replace("{name}", name);
      link.href = target.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      return link;
    }
    const mode = openMode();
    link.title = (
      mode === "same" ? copy.appsOpenAppNamedSame : copy.appsOpenAppNamed
    ).replace("{name}", name);
    if (target.kind === "hosted") {
      link.href = target.href;
      const where = appLinkTarget(mode);
      if (where.target !== null) link.target = where.target;
      link.rel = where.rel;
      return link;
    }
    link.href = target.overview;
    link.dataset.route = "";
    link.addEventListener("click", (event) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      void openLocal(target, name);
    });
    return link;
  }

  // --- Opening a service's page ------------------------------------------

  // A service's page in Služby serveru (root decision 0209 point 6, decision
  // F32's addendum of 2026-10-24): on this Environment's loopback, in its
  // Environment browser, shown in the right panel. It opens as Nová karta
  // opens a page for the Launchpad's strip (`POST /api/new-tab/open`, F47
  // point 8): the Launchpad holds the tab, and the hub answers a second
  // click with the tab of the strip that already shows the page (F57 point
  // 7), so one service has one tab. The page opens signed out; nothing here
  // touches its key (0209 addendum (a)).
  let opening: string | null = null;
  async function openService(id: string): Promise<void> {
    const copy = options.copy();
    const page = catalog === null ? null : servicePageOf(catalog, id);
    if (page === null) {
      say(copy.appsServiceNoPage);
      return;
    }
    // A second click while the first one opens is the same tab anyway.
    if (opening === id) return;
    opening = id;
    let view: string | null = null;
    try {
      const { value, ok } = await options.post("/api/new-tab/open", {
        url: page,
        strip: launchpadStrip,
      });
      const answer = ok && value !== null && typeof value === "object";
      const shown = answer ? (value as { view?: unknown }).view : undefined;
      view = typeof shown === "string" ? shown : null;
    } catch {
      view = null;
    } finally {
      opening = null;
    }
    if (view === null || !options.showView(view))
      say(copy.appsServiceOpenFailed);
  }

  // A link to a service's page: a plain click opens it here; the link
  // itself (`/service/<id>`) opens it from a new tab of this browser too.
  function serviceLink(
    action: Extract<AppsTile["action"], { kind: "service" }>,
    className: string,
  ): HTMLAnchorElement {
    const link = element("a", className);
    link.href = action.href;
    link.addEventListener("click", (event) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      void openService(action.service);
    });
    return link;
  }

  // What a tile, or a favourite in the column, is: a link that opens the
  // app or a service's page, a service repository's page, or a button that
  // says why there is nothing to open.
  function actionNode(item: AppsTile, className: string): HTMLElement {
    if (item.action.kind === "open")
      return openLink(item.action.target, item.name, className);
    if (item.action.kind === "service")
      return serviceLink(item.action, className);
    if (item.action.kind === "route")
      return routeLink(item.action.href, className);
    const text = item.action.text;
    const button = element("button", `${className} is-button`);
    button.type = "button";
    button.addEventListener("click", () => say(text));
    return button;
  }

  // --- The "⋯" menu of a tile -------------------------------------------

  let openMenu: (() => void) | null = null;
  document.addEventListener("click", (event) => {
    if (openMenu === null) return;
    const target = event.target;
    if (target instanceof Element && target.closest(".tile-menu")) return;
    openMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && openMenu !== null) {
      event.preventDefault();
      openMenu();
    }
  });

  // "Přístup k modulu" (root decision 0185 S15, issue #151): the module in
  // its Organization's Dashboard, in this window, for Organization
  // Owners (the Organization Owner answer of "+ Nový modul") and Module
  // Maintainers (GitHub's
  // `maintain` on the module's repository); moduleAccessTarget says where
  // and whether. The Dashboard decides again with its own live read: the item
  // grants nothing. A Module Maintainer's answer is asked once it is older than the
  // server's cache; `settled` runs when it arrives.
  function askMaintainer(
    group: CatalogGroupEntry,
    item: AppsTile,
    settled: () => void,
  ) {
    if (catalog === null || item.kind !== "module") return;
    const organization = catalogOrganizationKey(catalog, group.organization);
    if (organization === null) return;
    const module = item.entry.module.module;
    const { ask } = maintainers.read(organization, module);
    if (ask === null) return;
    void options
      .get(
        `/api/organizations/${encodeURIComponent(organization)}/modules/${encodeURIComponent(module)}/maintain`,
      )
      .then(({ value, ok }) =>
        maintainers.settle(
          organization,
          module,
          ask,
          ok &&
            !!value &&
            typeof value === "object" &&
            (value as { maintain?: unknown }).maintain === true,
        ),
      )
      .catch(() => maintainers.settle(organization, module, ask, false))
      .finally(settled);
  }
  // Release from Apps (decision 0249 point 7, module-release.ts): what a
  // module's menu offers, asked when the person reaches for it and kept
  // while the page is open; null (no item) wherever the Launchpad finds no
  // release declaration it may read, or cannot ask.
  const releaseOffers = new Map<
    string,
    Promise<"release" | "request" | null>
  >();
  function askRelease(
    group: CatalogGroupEntry,
    item: AppsTile,
  ): Promise<"release" | "request" | null> {
    if (catalog === null || item.kind !== "module")
      return Promise.resolve(null);
    const organization = catalogOrganizationKey(catalog, group.organization);
    if (organization === null) return Promise.resolve(null);
    const module = item.entry.module.module;
    const key = `${organization}/${module}`;
    const known = releaseOffers.get(key);
    if (known !== undefined) return known;
    const answer = options
      .get(
        `/api/organizations/${encodeURIComponent(organization)}/modules/${encodeURIComponent(module)}/release`,
      )
      .then(({ value, ok }) => {
        const offer =
          ok && value && typeof value === "object"
            ? (value as { offer?: { action?: unknown } | null }).offer
            : null;
        return offer?.action === "release" || offer?.action === "request"
          ? offer.action
          : null;
      })
      .catch(() => null);
    releaseOffers.set(key, answer);
    return answer;
  }
  // Whether an Application's host admits MCP sign-in for it, by the
  // Launchpad's probe, asked once per origin while the page is open.
  const mcpAnswers = new Map<string, Promise<boolean>>();
  const offersMcp = (origin: string): Promise<boolean> => {
    let answer = mcpAnswers.get(origin);
    if (answer === undefined) {
      answer = options
        .post("/api/apps/mcp-probe", { origin })
        .then(
          ({ value, ok }) =>
            ok &&
            typeof value === "object" &&
            value !== null &&
            (value as { admits?: unknown }).admits === true,
        )
        .catch(() => false);
      // An Application that could not be asked is asked again later.
      void answer.then((offers) => {
        if (!offers) mcpAnswers.delete(origin);
      });
      mcpAnswers.set(origin, answer);
    }
    return answer;
  };
  const maintainerOf = (group: CatalogGroupEntry, item: AppsTile) => {
    if (catalog === null || item.kind !== "module") return false;
    const organization = catalogOrganizationKey(catalog, group.organization);
    return (
      organization !== null &&
      maintainers.peek(organization, item.entry.module.module)
    );
  };

  function tileMenu(
    item: AppsTile,
    group: CatalogGroupEntry,
    owner: boolean,
  ): HTMLElement {
    const copy = options.copy();
    const box = element("div", "tile-menu");
    const button = element("button", "tile-menu-button");
    button.type = "button";
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute(
      "aria-label",
      copy.appsMore.replace("{name}", item.name),
    );
    button.append(svg("more"));
    const list = element("div", "tile-menu-list");
    list.setAttribute("role", "menu");
    list.hidden = true;
    const close = () => {
      list.hidden = true;
      box.classList.remove("is-open");
      button.setAttribute("aria-expanded", "false");
      openMenu = null;
    };
    const star = element("button", "tile-menu-item");
    star.type = "button";
    star.setAttribute("role", "menuitem");
    star.disabled = favoritesPending(group);
    if (item.favorite) star.classList.add("is-favorite");
    star.append(
      svg(item.favorite ? "star-filled" : "star"),
      star.disabled
        ? copy.appsFavoritesLoading
        : item.favorite
          ? copy.appsFavoriteRemove
          : copy.appsFavoriteAdd,
    );
    star.addEventListener("click", () => {
      close();
      void toggle(group, item.key);
    });
    // A guest Module is no favourite of this Organization.
    if (item.kind !== "guest") list.append(star);
    if (item.info !== null) {
      // A module's overview and a service repository's page are routes of
      // this page; any other repository's information is its GitHub page.
      const route = item.kind === "module" || item.info.startsWith("/");
      const info = route
        ? routeLink(item.info, "tile-menu-item")
        : element("a", "tile-menu-item");
      if (!route) {
        info.href = item.info;
        info.target = "_blank";
        info.rel = "noopener noreferrer";
      }
      info.setAttribute("role", "menuitem");
      info.append(
        svg("info"),
        item.kind === "module" || item.kind === "guest"
          ? copy.appsInfoModule
          : copy.appsInfoRepository,
      );
      info.addEventListener("click", close);
      list.append(info);
    }
    // The Module's development version (decision 0249): where the tile opens
    // its Application, this Environment's app from `main`, for the people who
    // build it; a tile here means the Module is in this Environment.
    if (item.kind === "module" && item.development !== null) {
      const development = openLink(
        item.development,
        item.name,
        "tile-menu-item",
      );
      development.title = copy.appsDevelopmentHint;
      development.setAttribute("role", "menuitem");
      development.append(svg("external"), copy.appsDevelopment);
      development.addEventListener("click", close);
      list.append(development);
    }
    // "Připojit k agentům" (plan LZD-0037): where the account says the
    // Application offers an MCP server, the page of Integrace that connects
    // it to this Environment's agents, filled in; the person confirms and
    // signs in there. Beside the account's `mcp`, the item waits in its
    // place, hidden, until this Environment's probe finds the Application's
    // host admitting MCP sign-in for that origin. A plain link in this window: the
    // page's own moves keep only the path, and the form reads the query.
    if (item.kind === "module" && item.agents !== null) {
      const agents = element("a", "tile-menu-item");
      agents.href = item.agents.path;
      agents.title = copy.appsConnectAgentsHint;
      agents.setAttribute("role", "menuitem");
      agents.append(svg("bot"), copy.appsConnectAgents);
      agents.addEventListener("click", close);
      agents.hidden = true;
      list.append(agents);
      void offersMcp(item.agents.origin).then((offers) => {
        agents.hidden = !offers;
      });
    }
    // "Povolit vydání" or "Požádat o vydání" (decision 0249 point 7): only
    // where the Launchpad reads that the Application's declaration follows a
    // release branch, so the item waits in its place, hidden, until that
    // answer comes, and stays hidden without one.
    let releaseAsked = false;
    const release = element("button", "tile-menu-item");
    release.type = "button";
    release.setAttribute("role", "menuitem");
    release.hidden = true;
    if (item.kind === "module") list.append(release);
    const askReleaseOnce = () => {
      if (releaseAsked || item.kind !== "module" || catalog === null) return;
      releaseAsked = true;
      const organization = catalogOrganizationKey(catalog, group.organization);
      void askRelease(group, item).then((action) => {
        if (action === null || organization === null) return;
        const copy = options.copy();
        release.replaceChildren(
          svg(action === "release" ? "upload" : "external"),
          action === "release" ? copy.appsRelease : copy.appsReleaseRequest,
        );
        release.onclick = () => {
          close();
          options.release(
            {
              organization,
              module: item.entry.module.module,
              name: item.name,
              action,
            },
            button,
          );
        };
        release.hidden = false;
      });
    };
    // A guest Module's repository on GitHub, beside its overview.
    if (item.kind === "guest" && item.guest.url !== null) {
      const github = element("a", "tile-menu-item");
      github.href = item.guest.url;
      github.target = "_blank";
      github.rel = "noopener noreferrer";
      github.setAttribute("role", "menuitem");
      github.append(svg("external"), copy.appsInfoGuest);
      github.addEventListener("click", close);
      list.append(github);
    }
    // "Zpřístupnit kolegům" (decision 0231): the Assigned User of this Work
    // Environment makes the application available in the Organization's
    // Dashboard, in this window, and comes back to the Module's page. Right
    // after the overview, before the access items, which may join the open
    // menu later.
    const share = tileShareTarget(item, group, shareInput());
    if (share !== null) {
      const link = element("a", "tile-menu-item");
      link.href = share;
      link.title = copy.appsShareHint;
      link.setAttribute("role", "menuitem");
      link.append(svg("key"), copy.appsShare);
      link.addEventListener("click", close);
      list.append(link);
    }
    // Whether the menu could ever offer it (a module, a Dashboard page),
    // before any Module Maintainer answer.
    const reachable =
      moduleAccessTarget(item, group, options.dashboard, {
        owner: true,
        maintainer: true,
      }) !== null;
    let accessShown = false;
    const showAccess = () => {
      const access = accessShown
        ? null
        : moduleAccessTarget(item, group, options.dashboard, {
            owner,
            maintainer: maintainerOf(group, item),
          });
      if (access === null) return;
      accessShown = true;
      // A plain link: the same window, no new-tab arrow.
      const link = element("a", "tile-menu-item");
      link.href = access;
      link.setAttribute("role", "menuitem");
      link.append(svg("users"), copy.appsModuleAccess);
      link.addEventListener("click", close);
      list.append(link);
    };
    showAccess();
    // "Přesunout do karty" (decision F32's addendum of 2026-10-16): the
    // Organization Owner arranges the tabs in its Dashboard.
    const tabs = workspaceTabsTarget(item, group, options.dashboard, owner);
    if (tabs !== null) {
      const link = element("a", "tile-menu-item");
      link.href = tabs;
      link.setAttribute("role", "menuitem");
      link.append(svg("folder"), copy.appsMoveToTab);
      link.addEventListener("click", close);
      list.append(link);
    }
    // A Module Maintainer's answer is asked when the person reaches for the
    // menu, and
    // the item joins the open menu when it comes.
    const reach = () => {
      askReleaseOnce();
      if (reachable && !owner)
        askMaintainer(group, item, () => {
          if (!list.hidden) showAccess();
        });
    };
    button.addEventListener("pointerenter", reach);
    button.addEventListener("focus", reach);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!list.hidden) {
        close();
        return;
      }
      reach();
      showAccess();
      openMenu?.();
      list.hidden = false;
      box.classList.add("is-open");
      button.setAttribute("aria-expanded", "true");
      openMenu = close;
      list
        .querySelector<HTMLElement>(".tile-menu-item:not(:disabled)")
        ?.focus();
    });
    box.append(button, list);
    return box;
  }

  function tile(
    item: AppsTile,
    group: CatalogGroupEntry,
    owner: boolean,
  ): HTMLElement {
    const copy = options.copy();
    const wrap = element("div", "tile-wrap");
    const node = actionNode(item, "tile");
    node.dataset.kind = item.kind;
    if (item.kind === "module" || item.kind === "guest")
      node.style.setProperty("--stone-accent", item.stone.accent);
    const name = element("span", "tile-name", item.name);
    if (item.favorite) {
      const star = element("span", "tile-star");
      star.title = copy.appsFavoriteMark;
      star.append(
        svg("star-filled"),
        element("span", "sr-only", copy.appsFavoriteMark),
      );
      name.append(star);
    }
    const text = element("span", "tile-body");
    text.append(name, element("span", "tile-desc", item.description));
    // A service repository's one extended function, in the wireframe's
    // blue (root decision 0209 point 6, prototypes-lazurio #71).
    if (item.action.kind === "service")
      text.append(element("span", "tile-service", copy.appsServiceOpen));
    node.append(tileMark(item, 48), text);
    wrap.append(node, tileMenu(item, group, owner));
    return wrap;
  }

  // "+ Nový modul" (2026-10-04): the last tile of Workspace. An Organization
  // Owner gets it as it was; before the first module, the Organization
  // Owner's Workspace has only it (#376). An Organization Member, a Module
  // Maintainer too, gets it muted with
  // a lock (F36's addendum of 2026-11-05): a button, never disabled, since
  // the dialog tells them what happens and sends the Organization Admin a request. In the
  // personal space, the Organization Owner's tile for its verified holder, with the prompt
  // `new-personal-module` (root decision 0185's addendum of 2026-10-13);
  // `newModuleOffer` in apps-view.ts decides who gets which. The tile opens
  // the dialog; the dialog hands the brief to Chat (ui.ts `handOver`).
  function newModuleTile(offer: NewModuleOffer): HTMLElement {
    const copy = options.copy();
    const member = offer.variant === "member";
    const button = element(
      "button",
      `tile tile--new is-button${member ? " tile--request" : ""}`,
    );
    button.type = "button";
    button.setAttribute("aria-haspopup", "dialog");
    const mark = element("span", "tile-mark tile-mark--new");
    mark.append(svg(member ? "lock" : "plus"));
    const text = element("span", "tile-body");
    text.append(
      element("span", "tile-name", copy.appsNewModule),
      element(
        "span",
        "tile-desc",
        member ? copy.appsNewModuleRequestSub : copy.appsNewModuleSub,
      ),
    );
    button.append(mark, text);
    button.dataset.prompt = offer.id;
    button.dataset.guide = "apps-new-module";
    button.addEventListener("click", () => options.newModule(offer, button));
    return button;
  }

  // This Environment's place in an Organization: GitHub's own answer through
  // the Launchpad, fail closed, asked again once it is older than the
  // server's cache or the bound login changed. An Organization Owner founds
  // modules, an Organization Member asks the Organization Admin for them.
  function roleOf(
    value: Catalog,
    group: CatalogGroupEntry,
  ): Readonly<{ owner: boolean; member: boolean }> {
    const none = { owner: false, member: false };
    const login = group.organization.forgeLogin;
    if (group.sections === null || login === undefined) return none;
    const organization = catalogOrganizationKey(value, group.organization);
    if (organization === null) return none;
    const { owner, ask } = owners.read(organization, login);
    const { owner: member, ask: memberAsk } = members.read(organization, login);
    const settle = (answer: { owner?: unknown; member?: unknown }) => {
      if (ask !== null)
        owners.settle(organization, login, ask, answer.owner === true);
      if (memberAsk !== null)
        members.settle(organization, login, memberAsk, answer.member === true);
    };
    if (ask !== null || memberAsk !== null)
      void options
        .get(`/api/organizations/${encodeURIComponent(organization)}/owner`)
        .then(({ value: answer, ok }) =>
          settle(
            ok && answer && typeof answer === "object"
              ? (answer as { owner?: unknown; member?: unknown })
              : {},
          ),
        )
        .catch(() => settle({}))
        .finally(() => {
          wakeForOwners();
          // Drawn again only when the answer changes what is shown.
          if (
            owners.peek(organization, login) !== owner ||
            members.peek(organization, login) !== member
          )
            render();
        });
    return { owner, member };
  }

  // Wakes the page when the earliest Organization Owner answer expires, so that a shown
  // "+ Nový modul" is asked again without any navigation.
  let ownerWake: ReturnType<typeof setTimeout> | undefined;
  function wakeForOwners() {
    clearTimeout(ownerWake);
    const next = owners.nextExpiry();
    if (next === null) return;
    ownerWake = setTimeout(
      () => {
        render();
        wakeForOwners();
      },
      Math.max(1000, next - Date.now()),
    );
  }

  // The tab each Organization's Workspace shows, by its name, for this
  // page; a new page starts on the first tab.
  const selectedTabs = new Map<string, string>();
  const tabsKey = (group: CatalogGroupEntry) =>
    group.organization.organization ?? group.organization.directory;
  const focusTab = () =>
    body
      .querySelector<HTMLButtonElement>('.workspace-tab[aria-selected="true"]')
      ?.focus();

  // Where the guide's principle Moduly points at a module.
  const markFirstModule = (grid: HTMLElement) => {
    const first = grid.querySelector<HTMLElement>('.tile[data-kind="module"]');
    if (first !== null) first.dataset.guide = "apps-module";
  };

  function section(
    value: AppsSection,
    group: CatalogGroupEntry,
    owner: boolean,
    offer: NewModuleOffer | null,
  ): HTMLElement {
    const part = element("section", "apps-section");
    part.dataset.section = value.kind;
    const head = appsSectionHead(
      value,
      workspaceTabsTarget(null, group, options.dashboard, owner),
    );
    const top = element("div", "section-head");
    top.append(element("h2", "section-pill", head.flag));
    if (head.badge !== null) {
      const badge = element("span", "section-badge", head.badge.text);
      badge.title = head.badge.hint;
      top.append(badge);
    }
    const grid = element("div", "tile-grid");
    if (head.end.kind === "count") {
      top.append(element("span", "section-count", head.end.count));
      grid.append(...value.tiles.map((item) => tile(item, group, owner)));
      if (offer !== null) grid.append(newModuleTile(offer));
      markFirstModule(grid);
      part.append(top, grid);
      return part;
    }
    // The Organization's own tabs (decision F32's addendum of 2026-10-16),
    // the WAI-ARIA tabs pattern: arrows, Home and End move between them.
    const { tabs, edit } = head.end;
    const key = tabsKey(group);
    const first = tabs[0];
    const selected =
      tabs.find((tab) => tab.name === selectedTabs.get(key)) ?? first;
    const list = element("div", "workspace-tabs");
    list.setAttribute("role", "tablist");
    list.setAttribute("aria-label", value.title);
    const panel = element("div", "workspace-tab-panel");
    panel.id = "apps-workspace-panel";
    panel.setAttribute("role", "tabpanel");
    panel.tabIndex = 0;
    const select = (next: AppsTab | undefined) => {
      if (next === undefined) return;
      selectedTabs.set(key, next.name);
      render();
      focusTab();
    };
    tabs.forEach((tab, index) => {
      const button = element("button", "workspace-tab", tab.name);
      button.type = "button";
      button.id = `apps-workspace-tab-${index}`;
      button.setAttribute("role", "tab");
      button.setAttribute("aria-controls", panel.id);
      button.setAttribute("aria-selected", String(tab === selected));
      button.tabIndex = tab === selected ? 0 : -1;
      if (tab === selected) panel.setAttribute("aria-labelledby", button.id);
      button.addEventListener("click", () => select(tab));
      button.addEventListener("keydown", (event) => {
        const last = tabs.length - 1;
        const next =
          event.key === "ArrowRight"
            ? tabs[index === last ? 0 : index + 1]
            : event.key === "ArrowLeft"
              ? tabs[index === 0 ? last : index - 1]
              : event.key === "Home"
                ? tabs[0]
                : event.key === "End"
                  ? tabs[last]
                  : undefined;
        if (next === undefined) return;
        event.preventDefault();
        select(next);
      });
      list.append(button);
    });
    // The switch and "Upravit karty" after it, together at the head's right
    // end (decision F32's addendum of 2026-10-19).
    const end = element("div", "workspace-head-end");
    end.append(list);
    if (edit !== null) {
      const link = element(
        "a",
        "workspace-tabs-edit",
        options.copy().appsTabsEdit,
      );
      link.href = edit;
      end.append(link);
    }
    top.classList.add("workspace-head");
    top.append(end);
    grid.append(...selected.tiles.map((item) => tile(item, group, owner)));
    // "+ Nový modul" stays with the first tab, where a new module lands.
    if (offer !== null && selected === first) grid.append(newModuleTile(offer));
    markFirstModule(grid);
    panel.append(grid);
    part.append(top, panel);
    return part;
  }

  // --- The column: favourites -------------------------------------------

  function drawFavorites(value: Catalog, group: CatalogGroupEntry | null) {
    const copy = options.copy();
    if (group === null) {
      favoritesBox.replaceChildren();
      return;
    }
    const label = element("p", "column-label", copy.appsFavorites);
    label.id = "column-favorites";
    // A first account read can need bounded recovery. Show that it is pending
    // instead of presenting an empty list or silently queueing star clicks.
    if (favoritesPending(group)) {
      const loading = element("p", "column-hint", copy.appsFavoritesLoading);
      loading.setAttribute("role", "status");
      favoritesBox.replaceChildren(label, loading);
      return;
    }
    const items = favoriteTiles(
      value,
      group,
      copy,
      options.entry(),
      favoritesOf(group),
      tileApplications(group),
    );
    if (items.length === 0) {
      favoritesBox.replaceChildren(
        label,
        element("p", "column-hint", copy.appsFavoritesHint),
      );
      return;
    }
    const list = element("ul", "menu");
    list.setAttribute("aria-labelledby", label.id);
    list.append(
      ...items.map((item) => {
        const entry = element("li");
        // A favourite opens the app straight away, like its tile.
        const link = actionNode(item, "menu-item");
        link.append(
          tileMark(item, 20),
          element("span", "menu-name", item.name),
        );
        if (item.action.kind === "open" && openMode() === "tab")
          link.append(svg("external", "icon menu-external"));
        entry.append(link);
        return entry;
      }),
    );
    favoritesBox.replaceChildren(label, list);
  }

  // --- Zkontrolovat přístupy --------------------------------------------

  // A person who was just given a module sees it at once instead of within
  // the hour (decision F36's addendum of 2026-11-05): the Organization's
  // synchronization runs now, the catalog is read again and the line under
  // the head says what is new, in the page's live status line.
  const accessPage = () => JSON.stringify(options.route());
  async function checkAccess(key: string, login: string) {
    if (access?.busy === true) return;
    const page = accessPage();
    const before = shownModules(catalog, login);
    access = {
      page,
      busy: true,
      line: { text: options.copy().accessChecking, tone: "quiet" },
    };
    render();
    let answer: ReturnType<typeof parseAccessCheck> = null;
    try {
      answer = parseAccessCheck(
        (
          await options.post(
            `/api/organizations/${encodeURIComponent(key)}/sync`,
            {},
          )
        ).value,
      );
    } catch {
      answer = null;
    }
    if (answer?.state === "checked") await refresh();
    const names =
      answer?.state === "checked"
        ? addedNames(answer.added, before, shownModules(catalog, login))
        : [];
    const removed =
      answer?.state === "checked"
        ? removedNames(answer.removed, catalog, login)
        : [];
    access = {
      page,
      busy: false,
      line: accessLine(answer, names, options.copy(), removed),
    };
    render();
  }

  // The button, where this Organization has it (`checksAccess`). Pressed, it
  // stays a button that keeps the focus; a second press waits for the first.
  function accessButton(group: CatalogGroupEntry | null): HTMLElement[] {
    const login = group?.organization.forgeLogin;
    if (
      catalog === null ||
      group === null ||
      group.sections === null ||
      login === undefined ||
      !options.checksAccess()
    )
      return [];
    const key = catalogOrganizationKey(catalog, group.organization);
    if (key === null) return [];
    const copy = options.copy();
    const busy = access?.busy === true;
    const button = element("button", "ghost access-check");
    button.type = "button";
    button.title = copy.accessHourly;
    button.dataset.guide = "apps-access";
    if (busy) {
      button.setAttribute("aria-disabled", "true");
      const spinner = element("span", "spinner");
      spinner.setAttribute("aria-hidden", "true");
      button.append(spinner, copy.accessChecking);
    } else button.append(svg("refresh"), copy.accessCheck);
    button.addEventListener("click", () => void checkAccess(key, login));
    return [button];
  }

  // --- The head: the Organization, and the Environment under it ---------

  function drawHead(group: CatalogGroupEntry | null) {
    const copy = options.copy();
    // The Organization's name opens its Dashboard (F36's addendum of
    // 2026-10-06): in this window, as "Přístup k modulu" does.
    const name = appsHeading(group, copy, options.dashboard);
    const heading = element("h1", "apps-title");
    if (name.link === null) heading.textContent = name.text;
    else {
      const link = element("a", "apps-title-link", name.text);
      link.href = name.link.href;
      link.title = name.link.title;
      heading.append(link);
    }
    heading.tabIndex = -1;
    heading.dataset.pageHeading = "";
    const where = element("div", "apps-where");
    const title = element("div", "apps-title-row");
    title.append(
      heading,
      ...(help === null ? [] : [help]),
      // In an empty space the button stands under its sentence instead.
      ...(emptyShown ? [] : accessButton(group)),
    );
    where.append(title);
    const environment = options.environment();
    if (environment !== null) {
      const line = element("span", "apps-environment");
      line.append(svg(environment.icon), environment.name);
      where.append(line);
    }
    headName.replaceChildren(
      ...(group === null ? [] : [orgMark(group, "org-mark")]),
      where,
    );
  }

  // --- The main views -----------------------------------------------------

  // The line until the Environment has its basics (root decisions 0188 and
  // 0201): one sentence and its buttons under the head. A button leads to
  // Začínáme and tells the page what to start there; "Vyřešit v Chatu" hands
  // the prompt over. No empty cards beside it.
  const setupStarts: Readonly<Record<SetupAction, string | null>> = {
    "open-start": settingsPath("start"),
    "sign-in-gh": settingsPath("start"),
    "install-content": settingsPath("start"),
    "resolve-in-chat": null,
  };
  function setupLineNode(line: SetupLine): HTMLElement {
    const box = element("div", "setup-line");
    box.dataset.tone = line.tone;
    box.setAttribute("role", "status");
    const actions = element("div", "setup-line-actions");
    line.actions.forEach(({ action, label }, index) => {
      const className = index === 0 ? "button primary" : "button";
      const path = setupStarts[action];
      const control =
        path === null
          ? element("button", className.replace("button", "").trim(), label)
          : routeLink(
              action === "open-start"
                ? path
                : `${path}#lazurio-start=${action}`,
              className,
              label,
            );
      if (control instanceof HTMLButtonElement) control.type = "button";
      control.dataset.setupAction = action;
      control.addEventListener("click", (event) => {
        const click = event as MouseEvent;
        if (
          click.button !== 0 ||
          click.metaKey ||
          click.ctrlKey ||
          click.shiftKey ||
          click.altKey
        )
          return;
        options.setupAction(action);
      });
      actions.append(control);
    });
    box.append(
      svg(line.icon),
      element("span", "setup-line-text", line.text),
      actions,
    );
    return box;
  }

  // Whether the Apps home shows its plain sentence of an empty space.
  let emptyShown = false;
  function appsHome(value: Catalog, group: CatalogGroupEntry | null): Node[] {
    const copy = options.copy();
    const parts: Node[] = [];
    emptyShown = false;
    const setup = options.setupLine();
    if (setup !== null) parts.push(setupLineNode(setup));
    if (group === null)
      return setup === null
        ? [element("p", "callout", copy.catalogEmpty)]
        : parts;
    if (
      !group.organization.executable &&
      group.organization.reason !== undefined
    )
      parts.push(statusLine(group.status));
    // An Organization Owner's Workspace shows even before its first module, ending with
    // "+ Nový modul" (#376), so GitHub's answer comes first.
    const { owner, member } = roleOf(value, group);
    // The rest in the order appsHomeParts gives: the plain sentence of an
    // empty space, the sections, and the personal space's starts last.
    for (const part of appsHomeParts(value, group, copy, {
      entry: options.entry(),
      favorites: favoritesOf(group),
      holder: options.holder(),
      setup: setup !== null,
      tabs: options.tabs(),
      owner,
      member,
      // Nothing about them until the account is read, and nothing when it
      // cannot be (decision 0231).
      shared: sharedApplicationsSection(
        group,
        account?.sharedApplications ?? null,
        copy,
        { dashboard: options.dashboard, current: options.here()?.id ?? null },
      ),
      applications: tileApplications(group),
    }))
      parts.push(
        part.kind === "empty"
          ? emptySpace(part.text, group)
          : part.kind === "section"
            ? section(part.section, group, owner, part.offer)
            : part.kind === "shared"
              ? sharedSection(part.section)
              : startsSection(part),
      );
    return parts;
  }

  // "Sdílené aplikace" (decision 0231, plan LZD-0009 M6): what colleagues
  // made available from their Work Environments, as applications and never
  // as Modules. A tile is one link to the application's origin, opened where
  // the account says, as a module's app; it has no "⋯" menu, no star and no
  // overview, so nothing leads to its source, a Chat or the hosting
  // Environment. The gateway there decides every request.
  function sharedSection(value: AppsSharedSection): HTMLElement {
    const part = element("section", "apps-section");
    part.dataset.section = "shared";
    const top = element("div", "section-head");
    top.append(
      element("h2", "section-pill", value.title),
      element("span", "section-count", value.count),
    );
    const grid = element("div", "tile-grid");
    grid.append(...value.tiles.map(sharedTile));
    part.append(top, grid);
    return part;
  }
  function sharedTile(item: SharedApplicationTile): HTMLElement {
    const copy = options.copy();
    const mode = openMode();
    const link = element("a", "tile");
    link.dataset.kind = "shared";
    link.dataset.role = item.roleKey;
    link.href = item.href;
    const where = appLinkTarget(mode);
    if (where.target !== null) link.target = where.target;
    link.rel = where.rel;
    link.title = (
      mode === "same" ? copy.appsSharedOpenSame : copy.appsSharedOpen
    ).replace("{name}", () => item.name);
    link.style.setProperty("--stone-accent", item.stone.accent);
    const text = element("span", "tile-body");
    text.append(
      element("span", "tile-name", item.name),
      element("span", "tile-desc", item.host),
      element("span", "tile-role", item.role),
    );
    link.append(stoneImage(item.stone.src, 48, "tile-stone"), text);
    return link;
  }

  // The sentence of an empty space, with Zkontrolovat přístupy where the
  // person waits for a module of the Organization.
  function emptySpace(text: string, group: CatalogGroupEntry): HTMLElement {
    emptyShown = true;
    const box = element("div", "apps-empty");
    box.append(element("p", "intro", text), ...accessButton(group));
    return box;
  }

  // "Co dalšího tu můžete dělat" (root decision 0185's addendum of
  // 2026-10-13, #359): after the personal space's modules, a quiet title,
  // never a third section pill, over one tile per start. Each is only a link
  // into the app that owns it. Chat and Automate are the switch's own
  // links: a plain click announces `lazurio-app` as their tab does and
  // follows the plain origin, where the app pairs the browser itself
  // (ui.ts); Integrace and Soubory move
  // within the page as the column's items do. A start whose app does not run
  // here is no link: muted, it says why in the switch's words.
  function startsSection(
    part: Extract<AppsHomePart, { kind: "starts" }>,
  ): HTMLElement {
    const box = element("section", "apps-starts");
    box.dataset.section = "starts";
    const title = element("h2", "apps-starts-title", part.title);
    title.id = "apps-starts-title";
    box.setAttribute("aria-labelledby", title.id);
    const grid = element("div", "tile-grid");
    grid.append(...part.starts.map(startTile));
    box.append(title, grid);
    return box;
  }
  function startTile(start: PersonalStart): HTMLElement {
    const mark = element("span", "tile-mark tile-mark--app");
    mark.setAttribute("aria-hidden", "true");
    if (start.key === "chat" || start.key === "automate") {
      // The switch's own glyph of the app.
      const glyph = icon(start.key, 22);
      glyph.classList.add("icon");
      mark.append(glyph);
    } else mark.append(svg(start.key === "files" ? "folder" : start.key));
    const text = element("span", "tile-body");
    text.append(
      element("span", "tile-name", start.name),
      element("span", "tile-desc", start.text),
    );
    const target = start.target;
    let node: HTMLElement;
    if (target === null) {
      node = element("span", "tile tile--off");
      node.setAttribute("aria-disabled", "true");
    } else if (target.kind === "route") node = routeLink(target.href, "tile");
    else {
      const link = element("a", "tile");
      link.href = target.href;
      link.addEventListener("click", (event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        const announced = link.dispatchEvent(
          new CustomEvent("lazurio-app", {
            detail: { app: target.app, href: target.href },
            bubbles: true,
            composed: true,
            cancelable: true,
          }),
        );
        if (!announced) event.preventDefault();
      });
      node = link;
    }
    node.dataset.start = start.key;
    node.append(mark, text);
    return node;
  }

  // A slug more than one candidate declares: their isolation, never one of
  // them. Each candidate is named by its directory, linked only where a name
  // selects exactly it.
  function ambiguousView(
    value: Catalog,
    candidates: readonly CatalogOrganization[],
  ): Node[] {
    const copy = options.copy();
    const card = element("div", "card");
    card.append(
      ...candidates.map((organization) => {
        const item = element("div", "row");
        const href = organizationRoute(value, organization);
        const title = element("div", "row-title");
        title.append(
          href === null
            ? organization.directory
            : routeLink(href, "", organization.directory),
        );
        item.append(title, statusLine(catalogStatus(organization, copy)));
        return item;
      }),
    );
    return [element("p", "callout", copy.catalogReasonDuplicate), card];
  }

  const factsCard = (entries: readonly CatalogFact[]) => {
    const list = element("dl", "card");
    list.append(
      ...entries.map(([label, value]) => {
        const item = element("div", "row");
        const main = element("div", "row-main");
        const detail = element("dd");
        if (typeof value === "string") detail.textContent = value;
        else {
          const lines = element("ul");
          lines.replaceChildren(
            ...value.map((line) => element("li", "", line)),
          );
          detail.replaceChildren(lines);
        }
        main.append(element("dt", "", label), detail);
        item.append(main);
        return item;
      }),
    );
    return list;
  };
  const group = (title: string, ...children: Node[]) => {
    const part = element("section", "group");
    const top = element("div", "group-head");
    top.append(element("h2", "", title));
    part.append(top, ...children);
    return part;
  };

  function moduleView(
    value: Catalog,
    scope: CatalogGroupEntry | null,
    organization: CatalogOrganization,
    module: CatalogModule,
  ): Node[] {
    const copy = options.copy();
    const back = routeLink(scopeRoute(value, scope), "back");
    back.append(svg("chevron-left"), copy.appsAll);
    const top = element("div", "module-head");
    const heading = element("h1", "module-title", moduleName(module));
    heading.tabIndex = -1;
    heading.dataset.pageHeading = "";
    const text = element("div", "module-head-text");
    text.append(
      heading,
      element("p", "module-meta", moduleDescription(module, copy)),
    );
    top.append(stoneImage(moduleStone(module).src, 64, "module-stone"), text);
    const target = tileTarget(value, organization, module, options.entry());
    // Beside the application, its Assigned User's "Zpřístupnit kolegům"
    // (decision 0231), before its primary Open.
    const share = shareTarget(
      scope,
      module,
      target,
      moduleRoute(value, organization, module),
      shareInput(),
    );
    if (share !== null) {
      const link = element("a", "button module-share");
      link.href = share;
      link.title = copy.appsShareHint;
      link.append(svg("key"), copy.appsShare);
      top.append(link);
    }
    if (target.kind === "hosted" || target.kind === "start") {
      const open = openLink(
        target,
        moduleName(module),
        "button primary module-open",
      );
      if (openMode() === "tab") open.append(svg("external"));
      open.append(copy.appsOpenApp);
      top.append(open);
    }
    const key = catalogOrganizationKey(value, organization);
    const log = element("div", "card");
    const logRow = element("div", "row");
    logRow.append(
      element("p", "row-desc", copy.appsLogHint),
      element(
        "code",
        "command",
        `lazurio module logs ${key ?? organization.directory}/${module.module}`,
      ),
    );
    log.append(logRow);
    return [
      back,
      top,
      ...(module.executable ? [] : [statusLine(catalogStatus(module, copy))]),
      // A module refused only by its preparation (decision F25) keeps its
      // card: its running app is read and stopped; Start answers the reason.
      ...(module.executable || module.preparationRefused
        ? [group(copy.moduleApplication, lifecycleCard(organization, module))]
        : []),
      group(copy.appsAbout, factsCard(moduleFacts(organization, module, copy))),
      group(copy.appsLog, log),
    ];
  }

  // A service repository's page, "Informace o repozitáři" (root decision
  // 0209 point 6, decision F32's addendum of 2026-10-24; the wireframe's
  // `RepositoryPage`, prototypes-lazurio #71): read-only, its folder where
  // the Organization declares it and its GitHub page, then a card "Služba"
  // per service of this Environment from it, with where it runs and the
  // address of its page. With one page the head opens it, as the tile does;
  // with more, each card opens its own. No app lifecycle, branches or log:
  // a repository has no app. A Personal Environment's own AI pool (root
  // decision 0181, addendum of 2026-11-05) has the same page in the
  // Personalspace group, in the person's words ("Váš AI pool").
  function repositoryView(
    value: Catalog,
    scope: CatalogGroupEntry | null,
    repository: CatalogRepository,
  ): Node[] {
    const copy = options.copy();
    const back = routeLink(scopeRoute(value, scope), "back");
    back.append(svg("chevron-left"), copy.appsAll);
    const top = element("div", "module-head");
    const heading = element("h1", "module-title", repository.slug);
    heading.tabIndex = -1;
    heading.dataset.pageHeading = "";
    const text = element("div", "module-head-text");
    const services = repository.services ?? [];
    const personal = scope?.sections === null;
    text.append(
      heading,
      element("p", "module-meta", servicesText(services, copy, personal)),
    );
    const mark = element("span", "module-mark");
    mark.setAttribute("aria-hidden", "true");
    mark.append(svg("folder"));
    top.append(mark, text);
    const pages = servicePages(repository);
    const [only] = pages;
    const opener = (service: string, className: string) => {
      const link = serviceLink(
        { kind: "service", service, href: servicePath(service) },
        className,
      );
      link.append(copy.appsServiceOpen);
      return link;
    };
    if (only !== undefined && pages.length === 1)
      top.append(opener(only.id, "button primary module-open"));
    const about = factsCard(repositoryFacts(repository, copy));
    if (repository.url !== null) {
      // Its GitHub page, where the repository itself is read.
      const row = element("div", "row");
      const main = element("div", "row-main");
      const detail = element("dd");
      const link = element(
        "a",
        "",
        repository.url.replace(/^https:\/\/github\.com\//, ""),
      );
      link.href = repository.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      detail.append(link);
      main.append(element("dt", "", copy.appsRepositoryGithub), detail);
      row.append(main);
      about.append(row);
    }
    const environment = options.environment()?.name ?? null;
    return [
      back,
      top,
      group(copy.appsRepositoryAbout, about),
      ...services.map((service) => {
        const card = factsCard(
          serviceFacts(service, environment, copy, personal),
        );
        // Several pages: each card opens its own, under its address.
        if (service.page !== null && pages.length > 1)
          card.lastElementChild
            ?.querySelector("dd")
            ?.append(" ", opener(service.id, "link-button"));
        return group(copy.appsServiceCard, card);
      }),
    ];
  }

  // A guest Module's overview (decision F67's addendum of 2026-11-01): what
  // the tile leaves out, read-only. Its stone, its slot id and its home
  // Organization with the badge, the one explanation, then its state with
  // what the person can do, its home, folder, GitHub page and that its app
  // opens in its home. Nothing here starts, prepares or changes anything.
  function guestView(
    value: Catalog,
    scope: CatalogGroupEntry | null,
    guest: CatalogGuestModule,
  ): Node[] {
    const copy = options.copy();
    const back = routeLink(scopeRoute(value, scope), "back");
    back.append(svg("chevron-left"), copy.appsAll);
    const look = guestLook(guest, copy);
    const top = element("div", "module-head");
    const heading = element("h1", "module-title", guestName(guest));
    heading.tabIndex = -1;
    heading.dataset.pageHeading = "";
    const badge = element("span", "section-badge", copy.appsGuestBadge);
    badge.title = copy.appsGuestHint;
    heading.append(" ", badge);
    const text = element("div", "module-head-text");
    text.append(
      heading,
      element(
        "p",
        "module-meta",
        `${look.description} · ${guest.homeOrganization}`,
      ),
    );
    top.style.setProperty("--stone-accent", look.stone.accent);
    top.append(stoneImage(look.stone.src, 64, "tile-stone"), text);
    const about = factsCard(guestFacts(guest, copy));
    if (guest.url !== null) {
      const row = element("div", "row");
      const main = element("div", "row-main");
      const detail = element("dd");
      const link = element(
        "a",
        "",
        guest.url.replace(/^https:\/\/github\.com\//, ""),
      );
      link.href = guest.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      detail.append(link);
      main.append(element("dt", "", copy.appsRepositoryGithub), detail);
      row.append(main);
      about.append(row);
    }
    return [
      back,
      top,
      element("p", "module-meta", copy.appsGuestHint),
      group(copy.appsInfoModule, about),
    ];
  }

  // The request path of one module: the name that selects exactly its
  // Organization, as its route uses, and the module id, each URL-encoded.
  function modulePathOf(
    organization: CatalogOrganization,
    module: CatalogModule,
    verb: "start" | "stop" | "status",
  ): string | null {
    const key =
      catalog === null ? null : catalogOrganizationKey(catalog, organization);
    return key === null
      ? null
      : `/api/modules/${encodeURIComponent(key)}/${encodeURIComponent(module.module)}/${verb}`;
  }
  const lifecycleKey = (
    organization: CatalogOrganization,
    module: CatalogModule,
  ) => modulePathOf(organization, module, "status") ?? "";

  // Reads the status of the module now shown; `settle` keeps reading while
  // a just-started app is not yet healthy (about half a minute at most).
  async function readStatus(
    organization: CatalogOrganization,
    module: CatalogModule,
    settle = false,
  ) {
    const path = modulePathOf(organization, module, "status");
    if (path === null || lifecycle === null) return;
    const key = lifecycle.key;
    for (let attempt = 0; attempt < (settle ? 30 : 1); attempt++) {
      if (attempt > 0) await new Promise((done) => setTimeout(done, 1000));
      if (lifecycle?.key !== key) return;
      let status: ModuleAnswer | ModuleBlocked | null = null;
      try {
        status = parseModuleResult((await options.get(path)).value);
      } catch {
        status = null;
      }
      if (lifecycle?.key !== key) return;
      lifecycle.status = status;
      render();
      if (!moduleSettling(status)) return;
    }
  }

  // `development`: the start of a static app's development version,
  // explicitly, after its build failed (decision F58).
  async function act(
    organization: CatalogOrganization,
    module: CatalogModule,
    action: "start" | "stop" | "development",
  ) {
    const verb = action === "development" ? "start" : action;
    const path = modulePathOf(organization, module, verb);
    if (path === null || lifecycle === null || lifecycle.busy) return;
    const key = lifecycle.key;
    lifecycle.busy = true;
    lifecycle.focus = true;
    lifecycle.message = options.copy().moduleBusy;
    render();
    let result: ModuleAnswer | ModuleBlocked | null = null;
    try {
      result = parseModuleResult(
        (
          await options.post(
            path,
            action === "development" ? { dev: true } : {},
          )
        ).value,
      );
    } catch {
      result = null;
    }
    if (lifecycle?.key !== key) return;
    lifecycle.busy = false;
    lifecycle.development = offersDevelopment(result);
    lifecycle.message = moduleResultMessage(result, options.copy());
    if (result?.kind === "module") lifecycle.status = result;
    render();
    await readStatus(organization, module, verb === "start");
  }

  // The module's app: its status with a dot, who keeps it running, why a
  // healthy app has no link, the result of the last action, and on the right
  // the one primary action and Open.
  function lifecycleCard(
    organization: CatalogOrganization,
    module: CatalogModule,
  ): HTMLElement {
    const copy = options.copy();
    const key = lifecycleKey(organization, module);
    const shown = lifecycleShown(lifecycle, refusedOpen, key);
    refusedOpen = shown.refusedOpen;
    lifecycle = shown.lifecycle;
    if (shown.fresh) void readStatus(organization, module);
    const current = shown.lifecycle;
    const view = moduleStatusView(current.status, copy);
    const card = element("div", "card module-lifecycle");
    const item = element("div", "row");
    const main = element("div", "row-main");
    const text = element("div", "row-copy");
    const line = element("p", "row-title catalog-status module-status");
    line.dataset.state = view.dot;
    line.append(dot(view.dot), view.text);
    if (view.code !== null) line.append(" ", element("code", "", view.code));
    text.append(line);
    if (view.ownership !== null)
      text.append(element("p", "row-desc", view.ownership));
    if (view.noLink !== null)
      text.append(element("p", "row-desc", view.noLink));
    if (view.buildNote !== undefined)
      text.append(element("p", "row-desc", view.buildNote));
    if (view.syncNote !== undefined)
      text.append(element("p", "row-desc", view.syncNote));
    const message = element("p", "row-status", current.message ?? "");
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");
    text.append(message);
    const control = element("div", "row-control");
    if (view.action !== null) {
      const action = view.action;
      const button = element(
        "button",
        action === "start" ? "primary" : "",
        action === "start" ? copy.moduleStart : copy.moduleStop,
      );
      button.type = "button";
      button.dataset.moduleAction = action;
      button.disabled = current.busy;
      button.addEventListener(
        "click",
        () => void act(organization, module, action),
      );
      control.append(button);
    }
    // After a failed build: the start that failed, or a running app whose
    // newest build failed (decision F58); or a built run that ended.
    if (
      current.development === true ||
      view.buildNote !== undefined ||
      view.development === true
    ) {
      const button = element("button", "", copy.moduleStartDev);
      button.type = "button";
      button.dataset.moduleAction = "development";
      button.disabled = current.busy;
      button.addEventListener(
        "click",
        () => void act(organization, module, "development"),
      );
      control.append(button);
    }
    if (view.link !== null) {
      const open = element("a", "button", copy.moduleOpen);
      open.href = view.link;
      const mode = openMode();
      const where = appLinkTarget(mode);
      if (where.target !== null) open.target = where.target;
      open.rel = where.rel;
      open.setAttribute(
        "aria-label",
        (mode === "same"
          ? copy.moduleOpenNamedSame
          : copy.moduleOpenNamed
        ).replace("{name}", moduleName(module)),
      );
      control.append(open);
    }
    main.append(text, control);
    item.append(main);
    card.append(item);
    return card;
  }

  // --- The left column ----------------------------------------------------

  /** Draws the route now shown from the catalog last read. */
  function render(route: PageRoute = options.route()) {
    const copy = options.copy();
    openMenu?.();
    // A finished check's line belongs to the page it ran on.
    if (access?.busy === false && access.page !== JSON.stringify(route))
      access = null;
    status.textContent =
      notice ??
      access?.line.text ??
      (state === "loading"
        ? copy.catalogLoading
        : state === "failed"
          ? copy.catalogLoadFailed
          : "");
    if (notice === null && access !== null)
      status.dataset.tone = access.line.tone;
    else delete status.dataset.tone;
    if (catalog === null) {
      favoritesBox.replaceChildren();
      body.replaceChildren();
      drawHead(null);
      head.hidden = false;
      return;
    }
    const scope = appsScope(catalog, route, copy);
    const selection = catalogSelection(catalog, route);
    if (scope !== null) options.space(appsSpaceOf(scope));
    home.href = scopeRoute(catalog, scope);
    if (
      (route.view === "home" || route.view === "organization") &&
      (selection.kind === "overview" || selection.kind === "organization")
    )
      home.setAttribute("aria-current", "page");
    else home.removeAttribute("aria-current");
    drawFavorites(catalog, scope);
    if (
      route.view !== "home" &&
      route.view !== "organization" &&
      route.view !== "module" &&
      route.view !== "repository" &&
      route.view !== "guest"
    )
      return;
    if (selection.kind === "missing") {
      head.hidden = false;
      drawHead(null);
      const missing = element("p", "callout");
      missing.append(
        copy.catalogNotFound,
        " ",
        routeLink("/", "", copy.appsAll),
      );
      body.replaceChildren(missing);
      return;
    }
    // The primary action is drawn again after every answer: keep the
    // keyboard focus on it.
    const focused =
      document.activeElement instanceof HTMLElement &&
      document.activeElement.dataset.moduleAction !== undefined;
    // A background answer redraws the page: a tab that had the keyboard
    // keeps it.
    const tabFocused =
      document.activeElement?.classList.contains("workspace-tab") === true;
    const accessFocused =
      document.activeElement?.classList.contains("access-check") === true;
    if (selection.kind !== "module") lifecycle = null;
    // A module's and a service repository's page draw their own head.
    const ownPage =
      selection.kind === "module" ||
      selection.kind === "repository" ||
      selection.kind === "guest";
    head.hidden = ownPage;
    // The body first: the head's button stands where the body leaves it.
    emptyShown = false;
    const shown =
      selection.kind === "ambiguous"
        ? ambiguousView(catalog, selection.candidates)
        : selection.kind === "module"
          ? moduleView(catalog, scope, selection.organization, selection.module)
          : selection.kind === "repository"
            ? repositoryView(catalog, scope, selection.repository)
            : selection.kind === "guest"
              ? guestView(catalog, scope, selection.guest)
              : appsHome(catalog, scope);
    if (!ownPage) drawHead(scope);
    body.replaceChildren(...shown);
    if (tabFocused) focusTab();
    if (accessFocused)
      document.querySelector<HTMLElement>(".access-check")?.focus();
    const action = body.querySelector<HTMLButtonElement>(
      "[data-module-action]",
    );
    if ((focused || lifecycle?.focus) && action && !action.disabled) {
      action.focus();
      if (lifecycle) lifecycle.focus = false;
    }
  }

  // A Personalspace group whose holder is not decided yet (#186): the
  // catalog never waits for GitHub, so the page reads it again shortly, a
  // few times at most, until the Launchpad's decision is there.
  let reread: ReturnType<typeof setTimeout> | undefined;
  let rereads = 0;
  function followPersonalspace() {
    clearTimeout(reread);
    if (catalog === null || personalspaceRereadMs(catalog, 0) === null) {
      // Decided: a group undecided again later starts over.
      rereads = 0;
      return;
    }
    const wait = personalspaceRereadMs(catalog, rereads);
    if (wait === null) return;
    rereads += 1;
    reread = setTimeout(() => void refresh(), wait);
  }

  /** Reads the catalog again (on load, on the way back to "Všechny moduly"
   * and on a language change). */
  async function refresh() {
    owners.clear();
    members.clear();
    maintainers.clear();
    // Only the first read shows that it is reading; a later one keeps the
    // page as it is until its answer.
    if (catalog === null) {
      state = "loading";
      render();
    }
    try {
      const { value, ok } = await options.post("/api/catalog", {});
      const parsed = ok ? parseCatalog(value) : null;
      if (parsed === null) throw new Error("Catalog unavailable");
      catalog = parsed;
      state = "loaded";
    } catch {
      state = "failed";
    } finally {
      render();
      options.loaded();
      followPersonalspace();
    }
  }

  // The catalog the page carries (its boot document) is followed the same.
  followPersonalspace();

  return {
    render(route?: PageRoute) {
      // A move ends the sentence about the last tile, unless it is the move
      // to the overview that sentence explains.
      if (route !== undefined && route.view !== "module") notice = null;
      render(route);
    },
    refresh,
    /** Opens the page of this Environment's service `id` in the right panel
     * (root decision 0209 point 6), as its tile does; a short message says
     * when there is none or it could not open. */
    openService,
    /** Whether the catalog is being read for the first time. */
    reading: () => state === "loading",
    /** The catalog as last read; null before the first answer. */
    current: (): Catalog | null => catalog,
    /** The display name of an Organization slug, once known. */
    displayName(slug: string): string | undefined {
      const organization =
        catalog === null ? undefined : routeOrganization(catalog, slug);
      return organization === undefined
        ? undefined
        : organizationName(organization);
    },
    /** A short message at the foot of the page. */
    say,
    /** The display name of the Organization of the Folder bound to a
     * GitHub login (or of that slug), once the catalog knows it. */
    organizationName(login: string): string | null {
      const key = login.toLowerCase();
      const found = catalog?.organizations.find(
        (organization) =>
          organization.forgeLogin?.toLowerCase() === key ||
          organization.organization?.toLowerCase() === key,
      );
      return found === undefined ? null : organizationName(found);
    },
    /** How many modules of an Organization of the Folder are on this
     * Environment, as its Workspace lists them (F32 addendum of
     * 2026-10-15), by the GitHub login its manifest binds it to; null when
     * the Folder has none such. */
    modulesOf(login: string): number | null {
      const key = login.toLowerCase();
      const found = catalog?.organizations.find(
        (organization) => organization.forgeLogin?.toLowerCase() === key,
      );
      return found === undefined
        ? null
        : found.modules.filter((module) => module.absent !== true).length;
    },
    /** The key of the Folder's one Organization (a work Environment's),
     * for its Organization Owner question; null with none or several. */
    soleOrganization(): string | null {
      if (catalog === null || catalog.organizations.length !== 1) return null;
      const [organization] = catalog.organizations;
      return organization === undefined
        ? null
        : catalogOrganizationKey(catalog, organization);
    },
  };
}
