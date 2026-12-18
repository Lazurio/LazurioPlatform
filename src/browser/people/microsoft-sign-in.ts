import type { CdpConnection } from "./cdp";

export const microsoftSignInOrigins = Object.freeze([
  "https://login.microsoftonline.com",
  "https://login.microsoft.com",
  "https://login.live.com",
]);

// Entra also uses sibling hosts. On the shared Microsoft and Live sites
// include the parent domain cookies sent to login, but leave other apps'
// host cookies (e.g. Outlook) alone.
function signInDomain(domain: string): boolean {
  const lower = domain.toLowerCase();
  if (lower === ".microsoft.com" || lower === ".live.com") return true;
  const host = lower.replace(/^\./, "");
  return ["microsoftonline.com", "login.microsoft.com", "login.live.com"].some(
    (site) => host === site || host.endsWith(`.${site}`),
  );
}

type Browser = Pick<CdpConnection, "send" | "close">;

// URLs alone miss non-root paths and partitioned cookies. Retain only
// deletion keys, never forward cookie values or accept an unreadable jar
// as evidence that the session is gone.
async function signInCookies({ send }: Browser) {
  const { cookies } = await send("Storage.getCookies");
  if (!Array.isArray(cookies)) throw new Error("Missing cookie list");
  const keys = [];
  for (const cookie of cookies) {
    const { domain, name, path, partitionKey } = cookie;
    if (
      typeof domain !== "string" ||
      !domain ||
      typeof name !== "string" ||
      typeof path !== "string"
    )
      throw new Error("Invalid cookie key");
    if (signInDomain(domain))
      keys.push({
        domain,
        name,
        path,
        ...(partitionKey === undefined ? {} : { partitionKey }),
      });
  }
  return keys;
}

/** F42 (c). Chromium needs a page session to clear origin storage. The
 * hidden blank target belongs to this socket and dies with it, even on a
 * failed attach. Never attach to or navigate a person's tab. */
export async function clearMicrosoftSignIn(
  connect: () => Promise<Browser>,
): Promise<boolean> {
  const browser = await connect();
  try {
    const { send } = browser;
    const { targetId } = await send("Target.createTarget", {
      url: "about:blank",
      background: true,
      hidden: true,
    });
    if (typeof targetId !== "string" || !targetId) return false;
    const { sessionId } = await send("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    if (typeof sessionId !== "string" || !sessionId) return false;
    let cleared = true;
    for (const origin of microsoftSignInOrigins) {
      await send(
        "Storage.clearDataForOrigin",
        { origin, storageTypes: "all" },
        sessionId,
      ).catch(() => {
        cleared = false;
      });
    }
    // Chromium can leave domain cookies even after every origin succeeded.
    for (const key of await signInCookies(browser)) {
      await send("Network.deleteCookies", key, sessionId).catch(() => {
        cleared = false;
      });
    }
    const remaining = await signInCookies(browser);
    return remaining.length === 0 && cleared;
  } finally {
    browser.close();
  }
}
