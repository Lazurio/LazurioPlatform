import {
  type Account,
  type AccountFavourites,
  accountWriter,
  createAccountFavourites,
  readAccount,
} from "@lazurio/platform/launchpad/account";
import { personalHolderOf } from "@lazurio/platform/launchpad/apps-view";
import { bootElementId, parseBoot } from "@lazurio/platform/launchpad/boot";
import {
  type CatalogGroupEntry,
  parseCatalog,
} from "@lazurio/platform/launchpad/catalog-view";
import { parseEntryAnswer } from "@lazurio/platform/launchpad/chat-view";
import { parseContentList } from "@lazurio/platform/launchpad/content-client";
import {
  favoritesKey,
  parseFavorites,
} from "@lazurio/platform/launchpad/favorites";
import type { CatalogOrganization } from "@lazurio/platform/organizations/catalog";
import {
  catalogGroups,
  catalogOrganizationKey,
} from "@lazurio/platform/organizations/catalog-selection";
import { readFrameAccount } from "@lazurio/platform/shell/account";
import { parseShell } from "@lazurio/platform/shell/contract";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { askLaunchpad, launchpadAtom } from "~/host/launchpad";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  type AppsSources,
  type Roles,
  verified,
  withFavorite,
} from "./appsView";

/** What the page was served with: the first drawing is already the page. */
const boot = parseBoot(document.getElementById(bootElementId)?.textContent);

/** Whether this Environment has a vault to open. */
export const vaultListed = boot?.vaultInApps !== false;

export const postJson = (
  path: string,
  body: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
) =>
  askLaunchpad(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    ...(signal === undefined ? {} : { signal }),
  });

async function answerOf(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`The Launchpad said ${response.status}`);
  return response.json();
}

export const catalogAtom = launchpadAtom("apps:catalog", async (signal) => {
  const catalog = parseCatalog(
    await answerOf(await postJson("/api/catalog", {}, signal)),
  );
  if (catalog === null) throw new Error("The catalog does not parse");
  return catalog;
});

// Both stand for as long as the page does, so the document's are enough.
export const shellAtom = launchpadAtom(
  "apps:shell",
  async (signal) =>
    boot?.shell ??
    parseShell(
      await answerOf(await askLaunchpad("/.lazurio/shell.json", { signal })),
    ),
);
const entryAtom = launchpadAtom(
  "apps:entry",
  async (signal) =>
    boot?.entry ??
    parseEntryAnswer(
      await answerOf(await askLaunchpad("/api/entry", { signal })),
    ),
);

const holderAtom = launchpadAtom("apps:holder", async (signal) =>
  personalHolderOf(
    parseContentList(
      await answerOf(await askLaunchpad("/api/content", { signal })),
    ),
  ),
);

const nobody: Roles = { owner: false, member: false };

/** What GitHub says of this Environment's identity in an Organization. */
const rolesAtom = Atom.family((organization: string) =>
  launchpadAtom(`apps:roles:${organization}`, async (signal) => {
    const answer = (await answerOf(
      await askLaunchpad(
        `/api/organizations/${encodeURIComponent(organization)}/owner`,
        { signal },
      ),
    )) as { owner?: unknown; member?: unknown } | null;
    return {
      owner: answer?.owner === true,
      member: answer?.member === true,
    };
  }),
);

/** Whether it may maintain a module's repository; asked only once the
 * module's menu opens. `at` is the Organization's key and the module's id. */
export const maintainerAtom = Atom.family((at: string) =>
  launchpadAtom(`apps:maintainer:${at}`, async (signal) => {
    const [organization = "", module = ""] = at.split("\n");
    const answer = (await answerOf(
      await askLaunchpad(
        `/api/organizations/${encodeURIComponent(organization)}/modules/${encodeURIComponent(module)}/maintain`,
        { signal },
      ),
    )) as { maintain?: unknown } | null;
    return answer?.maintain === true;
  }),
);

/** The person's Lazurio account; null where there is none to read. */
const accountAtom = launchpadAtom("apps:account", () =>
  readAccount(() => readFrameAccount(boot?.locale ?? null)),
);

// --- Favourites, kept where the Launchpad keeps them: with the account by
// the Organization, else in this browser under the same key.

/** The stars whose click the account has not answered yet. The gateway writes
 * for whoever is signed in as a request comes, so no click waits for its
 * turn: one on a star being saved is not taken. */
const savingAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(
  Atom.keepAlive,
  Atom.withLabel("apps:stars-saving"),
);
const starId = (slug: string | null, key: string) => `${slug}\n${key}`;

type Kept = AccountFavourites & Readonly<{ account: Account }>;

const accountFavoritesAtom = Atom.make((get): Kept | null => {
  const account = Option.getOrNull(AsyncResult.value(get(accountAtom)));
  const before = Option.getOrNull(get.self<Kept | null>());
  if (account === null) return null;
  // The stars clicked since stand until a newer answer, and until the last
  // of them is saved; somebody else's stars are their own.
  if (
    before !== null &&
    (before.account === account ||
      (get.once(savingAtom).size > 0 &&
        before.account.login !== null &&
        before.account.login === account.login))
  )
    return before;
  return {
    account,
    ...createAccountFavourites(account.favourites, accountWriter()),
  };
}).pipe(Atom.keepAlive, Atom.withLabel("apps:account-favorites"));

/** Favourites another tab, or this one, stored in the browser. */
const storedAtom = Atom.make(0).pipe(
  Atom.keepAlive,
  Atom.withLabel("apps:stored-favorites"),
);
const stored = () => appAtomRegistry.update(storedAtom, (count) => count + 1);
// Another tab keeps its stars in the same place.
window.addEventListener("storage", stored);

/** Whether the last star was not taken. */
export const starRefusedAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("apps:star-refused"),
);

/** The Organization whose favourites the account keeps; null for the
 * personal space and an Organization the Folder cannot read. */
const slugOf = (organization: CatalogOrganization): string | null =>
  isPersonal(organization) ? null : organization.organization;
const isPersonal = (organization: CatalogOrganization) =>
  organization.directory === "personalspace";
const browserKey = (organization: CatalogOrganization) =>
  favoritesKey(
    isPersonal(organization)
      ? "personalspace"
      : (organization.organization ?? organization.directory),
  );

function browserFavorites(
  organization: CatalogOrganization,
): readonly string[] {
  try {
    return parseFavorites(localStorage.getItem(browserKey(organization)));
  } catch {
    return [];
  }
}

const accountRead = () =>
  Option.isSome(AsyncResult.value(appAtomRegistry.get(accountAtom)));

/** Whether it is not known yet what the group's favourites are. */
export const starsPending = (
  { organization }: CatalogGroupEntry,
  account: AppsSources["account"],
) => slugOf(organization) !== null && account === undefined;

/** Stars or unstars at once, as the clicked star said it would; a star the
 * account refuses is taken back. */
export async function setStar(
  { organization }: CatalogGroupEntry,
  key: string,
  wanted: boolean,
): Promise<void> {
  const slug = slugOf(organization);
  const star = starId(slug, key);
  const saving = () => appAtomRegistry.get(savingAtom);
  if (saving().has(star) || (slug !== null && !accountRead())) return;
  appAtomRegistry.set(starRefusedAtom, false);
  const favourites = appAtomRegistry.get(accountFavoritesAtom);
  if (slug === null || favourites === null) {
    try {
      localStorage.setItem(
        browserKey(organization),
        JSON.stringify(
          withFavorite(browserFavorites(organization), key, wanted),
        ),
      );
    } catch {
      appAtomRegistry.set(starRefusedAtom, true);
    }
    stored();
    return;
  }
  if (favourites.list(slug).includes(key) === wanted) return;
  const written = favourites.toggle(slug, key);
  appAtomRegistry.set(savingAtom, new Set([...saving(), star]));
  const taken = await written;
  appAtomRegistry.set(
    savingAtom,
    new Set([...saving()].filter((each) => each !== star)),
  );
  // Whoever signed in meanwhile is told nothing of another person's star.
  const now = appAtomRegistry.get(accountFavoritesAtom);
  if (!taken && now?.account.login === favourites.account.login)
    appAtomRegistry.set(starRefusedAtom, true);
  if (saving().size === 0) appAtomRegistry.refresh(accountAtom);
}

/** The reads of what the person may do in what the catalog lists. */
const rights = new Set<Atom.Atom<unknown>>();

/** Asks for the catalog and those rights again. */
export function askAgain() {
  for (const atom of [catalogAtom, ...rights]) appAtomRegistry.refresh(atom);
}

/** What the Launchpad has said so far; null before it said anything. */
export const sourcesAtom = Atom.make((get): AppsSources | null => {
  const read = get(catalogAtom);
  const catalog = Option.getOrNull(AsyncResult.value(read)) ?? boot?.catalog;
  if (catalog == null) return null;
  const known = <A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>) =>
    Option.getOrUndefined(AsyncResult.value(get(atom)));
  let asking = false;
  const allowed = <A, E>(
    atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
    none: A,
  ) => {
    rights.add(atom);
    const answer = get(atom);
    if (AsyncResult.isInitial(answer)) asking = true;
    return verified(answer, none);
  };
  get(storedAtom);
  const saving = get(savingAtom);
  const account = known(accountAtom);
  const kept = get(accountFavoritesAtom);
  const favorites = new Map<CatalogOrganization, readonly string[]>();
  const roles = new Map<CatalogOrganization, Roles>();
  for (const organization of catalogGroups(catalog)) {
    const slug = slugOf(organization);
    favorites.set(
      organization,
      slug === null
        ? browserFavorites(organization)
        : account === undefined
          ? []
          : (kept?.list(slug) ?? browserFavorites(organization)),
    );
    const key = catalogOrganizationKey(catalog, organization);
    if (
      key !== null &&
      !isPersonal(organization) &&
      organization.forgeLogin !== undefined
    )
      roles.set(organization, allowed(rolesAtom(key), nobody));
  }
  const holder =
    catalog.personalspace === undefined ? null : allowed(holderAtom, null);
  return {
    catalog,
    entry: boot?.entry ?? known(entryAtom) ?? null,
    shell: boot?.shell ?? known(shellAtom) ?? null,
    account,
    holder,
    asking,
    favorites: (group) => favorites.get(group.organization) ?? [],
    saving: (group, key) => saving.has(starId(slugOf(group.organization), key)),
    roles: (group) => roles.get(group.organization) ?? nobody,
  };
}).pipe(Atom.withLabel("apps:sources"));
