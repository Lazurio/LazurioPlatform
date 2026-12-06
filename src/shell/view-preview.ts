// The view preview of a Module version (Matěj, 2026-12-06: „Přepínač
// pohledu: postavit teď.“ and „Přepínač pohledu: A, ve štítku STAGING“):
// whoever has the whole Environment sees a Module's app in STAGING or DEV as
// an Application Admin (decision 0231). The label of the version's frame
// (frame-element.ts) lets them see it as an Application User, or as a person
// without access, for a moment. It is a view, never access control: the
// person keeps the whole Environment, its source and its data.
//
// - "user": the overlay goes to the same address with `?lazurio-view=user`;
//   the page that comes sets the cookie `lazurio-view=user` on the app's own
//   origin and loads once more; `appAccess` of `@lazurio/module-kit`
//   0.10.0 and later then answers as for an Application User with
//   `preview: "user"`, and `dataWriter` still decides by the real entry.
//   The overlay offers it only when the app says it reads the cookie
//   (`get_app_context`: `preview_supported`), and turns it off again when the
//   app does not confirm it (`preview: "user"`), so the label never claims a
//   view the app does not show.
// - "none": the overlay draws the gateway's "no access" card over the page;
//   a person without a role never reaches the app, so the app takes no part.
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

/** The address parameter that carries a chosen view to the page that is to
 * show it (`?lazurio-view=user`): nothing is written before that page loads,
 * which then writes the cookie and removes the parameter. */
export const VIEW_PARAM = "lazurio-view";
/** Beside it, `?lazurio-view-unconfirmed=1`: the page went back from a view
 * the app did not confirm, and its menu says so. */
export const UNCONFIRMED_PARAM = "lazurio-view-unconfirmed";

/** Whether going from one view to another changes the role the app answers
 * with: the Application User is one role, the person's own view and "no
 * access" (a card over the page) the other. */
export function changesRole(from: ViewPreview, to: ViewPreview): boolean {
  return (from === "user") !== (to === "user");
}

/** The `document.cookie` assignment that keeps `view`: a session cookie of
 * this origin alone (no Domain), or its removal for the person's own view. */
export function viewCookie(view: ViewPreview): string {
  return view === "admin"
    ? `${VIEW_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; Secure`
    : `${VIEW_COOKIE}=${view}; Path=/; SameSite=Lax; Secure`;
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
