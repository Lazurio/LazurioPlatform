// The view preview of a Module version (Matěj, 2026-12-06: „Přepínač
// pohledu: postavit teď.“ and „Přepínač pohledu: A, ve štítku STAGING“):
// whoever has the whole Environment sees a Module's app in STAGING or DEV as
// an Application Admin (decision 0231). The label of the version's frame
// (frame-element.ts) lets them see it as an Application User, or as a person
// without access, for a moment. It is a view, never access control: the
// person keeps the whole Environment, its source and its data.
//
// - "user": the overlay goes to the same address with `?lazurio-view=user`,
//   an ordinary navigation, so the app's own guard of unsaved work applies
//   and a person who stays changes nothing. The Launchpad, which serves every
//   STAGING page of a person with the whole Environment (module-page.ts),
//   answers it before the app runs: it sets the cookie `lazurio-view=user` on
//   the app's own origin and sends the browser to the same address without
//   the parameter (303). It delivers each page with the view that page was
//   served with (`<lazurio-buddy view>`), which the label shows; never the
//   cookie. `appAccess` of `@lazurio/module-kit` 0.10.0 and later answers as
//   for an Application User with `preview: "user"`, and `dataWriter` still
//   decides by the real entry. The label shows the Application User only
//   once the app confirms it (`get_app_context`); when it does not, the
//   label claims nothing and the page goes back the same way.
// - "none": the overlay draws the gateway's "no access" card over the page,
//   for this tab alone; a person without a role never reaches the app, so
//   the app takes no part and no cookie changes.
// - The cookie is the app's, so the Application User holds for the whole app
//   in this browser, in every tab of it.
// - In production nothing is framed (`versionFrame`), so nothing is offered,
//   and the module kit ignores the cookie there.
// Pure: no DOM and no I/O.

/** What the person views the app as: their own view, or a preview. */
export type ViewPreview = "admin" | "user" | "none";

/** The cookie on the app's own origin; the module kit reads the same name
 * (`VIEW_PREVIEW_COOKIE`). */
export const VIEW_COOKIE = "lazurio-view";

/** The view a document's cookies ask for: a preview only when the cookie is
 * there exactly once with `user` or `none`; anything else is the person's own
 * view. */
export function viewOf(cookies: string): ViewPreview {
  const values = cookies
    .split(";")
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(`${VIEW_COOKIE}=`))
    .map((pair) => pair.slice(VIEW_COOKIE.length + 1));
  if (values.length !== 1) return "admin";
  return values[0] === "user" || values[0] === "none" ? values[0] : "admin";
}

/** The address parameter that carries a chosen view to the Launchpad
 * (`?lazurio-view=user` or `admin`): nothing is written before the page that
 * is to show it is asked for. */
export const VIEW_PARAM = "lazurio-view";
/** Beside `admin`, `?lazurio-view-unconfirmed=1`: the page goes back from a
 * view the app did not confirm. The Launchpad keeps it on the address it
 * sends to and serves that page with `<lazurio-buddy note="unconfirmed">`;
 * the overlay says so and removes it from the address. */
export const UNCONFIRMED_PARAM = "lazurio-view-unconfirmed";

/** The `Set-Cookie` value that keeps the Application User, or removes the
 * view for the person's own: a session cookie of the app's origin alone. */
export function viewCookie(view: "user" | "admin"): string {
  return view === "admin"
    ? `${VIEW_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; Secure`
    : `${VIEW_COOKIE}=${view}; Path=/; SameSite=Lax; Secure`;
}

/** The view a page was served with: the Application User only when its
 * request carried `lazurio-view=user` exactly once. */
export function servedView(cookieHeader: string | null): "user" | "admin" {
  return viewOf(cookieHeader ?? "") === "user" ? "user" : "admin";
}

/** A query's entries as written, with their keys decoded for comparison:
 * the app's own entries are kept byte for byte. */
function entries(query: string): { raw: string; key: string; value: string }[] {
  if (query === "") return [];
  return query.split("&").map((raw) => {
    const at = raw.indexOf("=");
    const decode = (part: string) => {
      try {
        return decodeURIComponent(part.replaceAll("+", " "));
      } catch {
        return part;
      }
    };
    return {
      raw,
      key: decode(at < 0 ? raw : raw.slice(0, at)),
      value: at < 0 ? "" : decode(raw.slice(at + 1)),
    };
  });
}

/** `pathAndQuery` (no fragment) with the view's parameters removed, the
 * app's own entries kept as written, and `add` appended. */
export function withView(pathAndQuery: string, add: readonly string[]): string {
  const at = pathAndQuery.indexOf("?");
  const path = at < 0 ? pathAndQuery : pathAndQuery.slice(0, at);
  const kept = entries(at < 0 ? "" : pathAndQuery.slice(at + 1))
    .filter(
      (entry) => entry.key !== VIEW_PARAM && entry.key !== UNCONFIRMED_PARAM,
    )
    .map((entry) => entry.raw);
  const query = [...kept, ...add].join("&");
  return query === "" ? path : `${path}?${query}`;
}

/** How the Launchpad answers a page asked for with a view: where it sends
 * the browser (the same path and query without the view, the app's own
 * entries as written) and which cookies it sets; null when the address asks
 * for no view. Only a GET changes the cookie; an unknown or repeated value
 * only cleans the address. Going back from an unconfirmed view keeps the
 * note on the address it sends to. */
export function viewTurn(
  pathAndQuery: string,
  method = "GET",
): Readonly<{ location: string; cookies: readonly string[] }> | null {
  const at = pathAndQuery.indexOf("?");
  const asked = entries(at < 0 ? "" : pathAndQuery.slice(at + 1)).filter(
    (entry) => entry.key === VIEW_PARAM,
  );
  if (asked.length === 0) return null;
  const view =
    asked.length === 1 &&
    (asked[0]?.value === "user" || asked[0]?.value === "admin")
      ? asked[0].value
      : null;
  const unconfirmed =
    view === "admin" &&
    entries(at < 0 ? "" : pathAndQuery.slice(at + 1)).some(
      (entry) => entry.key === UNCONFIRMED_PARAM && entry.value === "1",
    );
  return Object.freeze({
    location: withView(
      pathAndQuery,
      unconfirmed ? [`${UNCONFIRMED_PARAM}=1`] : [],
    ),
    cookies: Object.freeze(
      view !== null && method === "GET" ? [viewCookie(view)] : [],
    ),
  });
}

/** Whether a page's address carries the note of an unconfirmed view. */
export function noteOf(pathAndQuery: string): boolean {
  const at = pathAndQuery.indexOf("?");
  return entries(at < 0 ? "" : pathAndQuery.slice(at + 1)).some(
    (entry) => entry.key === UNCONFIRMED_PARAM && entry.value === "1",
  );
}

/** What the app said about the preview: whether it reads the cookie, and
 * whether this request was answered as the preview. */
export type PreviewSupport = Readonly<{
  supported: boolean;
  active: boolean;
}>;

/** The page path of the module kit's `get_app_context` (Module Standard,
 * "Tools for agents": `POST /api/agent-tools/<name>`). */
export const APP_CONTEXT_PATH = "/api/agent-tools/get_app_context";

/** Reads the app's answer to `get_app_context`: anything but a valid answer
 * that says `preview_supported: true` is an app that cannot show the view. */
export function previewSupportOf(body: unknown): PreviewSupport {
  const none = { supported: false, active: false };
  if (typeof body !== "object" || body === null) return none;
  const { ok, data } = body as { ok?: unknown; data?: unknown };
  if (ok !== true || typeof data !== "object" || data === null) return none;
  const { preview_supported: supported, preview } = data as {
    preview_supported?: unknown;
    preview?: unknown;
  };
  return supported === true
    ? { supported: true, active: preview === "user" }
    : none;
}

export type ViewCopy = Readonly<{
  /** The menu's title. */
  title: string;
  admin: string;
  /** Under the Application Admin: that it is the person's own access. */
  yours: string;
  user: string;
  none: string;
  /** Under the Application User when the app cannot show it. */
  unsupported: string;
  /** Under the Application User in DEV, where no person is stated. */
  devOnly: string;
  note: string;
  /** The label's preview field. */
  previewUser: string;
  previewNone: string;
  /** The way back's accessible name. */
  back: string;
  /** The version button's accessible name. */
  open: string;
  /** The gateway's "no access" card for an application, word for word: its
   * source is HumanAndMachine-ai/Machines
   * `workloads/workspace-vm/sign-in-pages.ts` (`noAccessCard`, `DENIED`'s
   * `application`, `HOME`, `CODE`). A change of the gateway's words changes
   * these too (HumanAndMachine-ai/Machines#1843). The preview shows how the
   * refusal looks; the refusal itself is the gateway's. */
  cardTitle: string;
  cardText: string;
  cardRetry: string;
  cardHome: string;
  cardCode: string;
}>;

export const viewCopy: Record<"cs" | "en", ViewCopy> = {
  cs: {
    title: "Zobrazit jako",
    admin: "Admin aplikace",
    yours: "Váš přístup",
    user: "Uživatel aplikace",
    none: "Bez přístupu",
    unsupported: "Tato aplikace to zatím neumí.",
    devOnly: "V DEV to nejde, jen ve STAGING.",
    note: "Jen pohled. Nic neotevírá ani nezavírá; Prostředí máte dál celé.",
    previewUser: "Náhled: Uživatel aplikace",
    previewNone: "Náhled: bez přístupu",
    back: "Zpět na váš pohled",
    open: "Zobrazit jako",
    cardTitle: "K této aplikaci nemáte přístup",
    cardText:
      "Váš účet Lazuria teď nemůže otevřít tuto aplikaci. Požádejte Admina Organizace o roli v ní a pak to zkuste znovu.",
    cardRetry: "Zkusit znovu",
    cardHome: "Přejít do Lazuria",
    cardCode: "Kód chyby 403",
  },
  en: {
    title: "View as",
    admin: "Application Admin",
    yours: "Your access",
    user: "Application User",
    none: "No access",
    unsupported: "This application cannot do this yet.",
    devOnly: "Not in DEV, only in STAGING.",
    note: "A view only. It opens and closes nothing; you keep the whole Environment.",
    previewUser: "Preview: Application User",
    previewNone: "Preview: no access",
    back: "Back to your view",
    open: "View as",
    cardTitle: "No access to this application",
    cardText:
      "Your Lazurio account cannot open this application right now. Ask the Admin of your Organization for a role in it, then try again.",
    cardRetry: "Try again",
    cardHome: "Go to Lazurio",
    cardCode: "Error code 403",
  },
};

/** The gateway card's way out (Machines `LAZURIO_HOME`, Auth `lazurioHomeUrl`). */
export const LAZURIO_HOME = "https://dashboard.lazurio.ai/";
