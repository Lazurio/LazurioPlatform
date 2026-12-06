import { describe, expect, test } from "bun:test";
import {
  APP_CONTEXT_PATH,
  noteOf,
  previewSupportOf,
  servedView,
  VIEW_COOKIE,
  viewCookie,
  viewCopy,
  viewOf,
  viewTurn,
  withView,
} from "../src/shell/view-preview";

// The view preview of a Module version (Matěj, 2026-12-06: „Přepínač
// pohledu: postavit teď.“ and „Přepínač pohledu: A, ve štítku STAGING“).

describe("the view a page's cookies ask for", () => {
  test("a preview only with the cookie exactly once and a known value", () => {
    expect(viewOf("a=1; lazurio-view=user; b=2")).toBe("user");
    expect(viewOf("lazurio-view=none")).toBe("none");
    for (const cookies of [
      "",
      "lazurio-view=admin",
      "lazurio-view=",
      "lazurio-view=user; lazurio-view=user",
      "lazurio-view=user; lazurio-view=none",
      "x-lazurio-view=user",
      "lazurio-viewer=user",
    ])
      expect(viewOf(cookies)).toBe("admin");
  });

  test("the cookie stays on the app's own origin for the session; the person's own view removes it", () => {
    expect(VIEW_COOKIE).toBe("lazurio-view");
    expect(viewCookie("user")).toBe(
      "lazurio-view=user; Path=/; SameSite=Lax; Secure",
    );
    expect(viewCookie("admin")).toBe(
      "lazurio-view=; Path=/; Max-Age=0; SameSite=Lax; Secure",
    );
    for (const view of ["user", "admin"] as const) {
      expect(viewCookie(view)).not.toContain("Domain");
      expect(viewCookie(view)).not.toContain("Expires");
    }
  });

  test("a page is served as the Application User only with the cookie exactly once", () => {
    expect(servedView("a=1; lazurio-view=user")).toBe("user");
    for (const header of [
      null,
      "",
      "lazurio-view=none",
      "lazurio-view=user; lazurio-view=user",
      "x-lazurio-view=user",
    ])
      expect(servedView(header)).toBe("admin");
  });
});

describe("how the Launchpad answers a page asked for with a view", () => {
  test("the cookie, and the same address without the view's parameters", () => {
    expect(viewTurn("/plans?x=1&lazurio-view=user&y=2")).toEqual({
      location: "/plans?x=1&y=2",
      cookies: ["lazurio-view=user; Path=/; SameSite=Lax; Secure"],
    });
    expect(viewTurn("/?lazurio-view=admin")).toEqual({
      location: "/",
      cookies: ["lazurio-view=; Path=/; Max-Age=0; SameSite=Lax; Secure"],
    });
  });

  test("going back from a view the app did not confirm keeps the note on the address it sends to", () => {
    expect(
      viewTurn("/a?lazurio-view=admin&lazurio-view-unconfirmed=1"),
    ).toEqual({
      location: "/a?lazurio-view-unconfirmed=1",
      cookies: ["lazurio-view=; Path=/; Max-Age=0; SameSite=Lax; Secure"],
    });
    expect(noteOf("/a?lazurio-view-unconfirmed=1")).toBe(true);
    expect(noteOf("/a?lazurio-view-unconfirmed=2")).toBe(false);
    // The note alone is no view: the page is served, with the note.
    expect(viewTurn("/a?lazurio-view-unconfirmed=1")).toBe(null);
  });

  test("the app's own query entries keep their exact form", () => {
    expect(
      viewTurn("/s?q=a%20b&flag&sig=x%2By%3D&lazurio-view=user&z=+")?.location,
    ).toBe("/s?q=a%20b&flag&sig=x%2By%3D&z=+");
    expect(
      withView("/s?q=a%20b&lazurio-view=admin", ["lazurio-view=user"]),
    ).toBe("/s?q=a%20b&lazurio-view=user");
    expect(withView("/s", [])).toBe("/s");
  });

  test("a HEAD only cleans the address; an unknown or repeated value too", () => {
    expect(viewTurn("/?lazurio-view=user", "HEAD")).toEqual({
      location: "/",
      cookies: [],
    });
    for (const asked of [
      "/?lazurio-view=none",
      "/?lazurio-view=root",
      "/?lazurio-view=user&lazurio-view=admin",
      "/?lazurio-view=user&lazurio-view-unconfirmed=1",
    ])
      expect(viewTurn(asked)?.location).toBe("/");
    expect(viewTurn("/?lazurio-view=none")?.cookies).toEqual([]);
    expect(viewTurn("/?lazurio-view=root")?.cookies).toEqual([]);
    expect(viewTurn("/plans?x=1")).toBe(null);
  });
});

describe("what the app says about the preview", () => {
  test("only module-kit's preview_supported: true offers the Application User", () => {
    expect(APP_CONTEXT_PATH).toBe("/api/agent-tools/get_app_context");
    expect(
      previewSupportOf({
        ok: true,
        data: { app_role: "user", preview_supported: true, preview: "user" },
      }),
    ).toEqual({ supported: true, active: true });
    expect(
      previewSupportOf({
        ok: true,
        data: { app_role: "admin", preview_supported: true, preview: null },
      }),
    ).toEqual({ supported: true, active: false });
  });

  test("an older kit, an app without tools or a failed answer cannot show it", () => {
    for (const body of [
      null,
      "x",
      {},
      { ok: false },
      { ok: true },
      { ok: true, data: null },
      // module-kit 0.9.0 and older: no preview_supported.
      { ok: true, data: { app_role: "admin", can_write: true } },
      { ok: true, data: { preview_supported: "true", preview: "user" } },
    ])
      expect(previewSupportOf(body)).toEqual({
        supported: false,
        active: false,
      });
  });
});

describe("the words of the switch", () => {
  test("Czech and English say the same things, as the approved prototype does", () => {
    expect(Object.keys(viewCopy.cs).sort()).toEqual(
      Object.keys(viewCopy.en).sort(),
    );
    expect(viewCopy.cs).toMatchObject({
      title: "Zobrazit jako",
      admin: "Admin aplikace",
      yours: "Váš přístup",
      user: "Uživatel aplikace",
      none: "Bez přístupu",
      note: "Jen pohled. Nic neotevírá ani nezavírá; Prostředí máte dál celé.",
      previewUser: "Náhled: Uživatel aplikace",
      previewNone: "Náhled: bez přístupu",
      cardTitle: "K této aplikaci nemáte přístup",
      unsupported: "Tato aplikace to zatím neumí.",
      devOnly: "V DEV to nejde, jen ve STAGING.",
    });
  });
});
