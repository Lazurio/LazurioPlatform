import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { messages } from "../src/launchpad/messages";
import {
  addRefusal,
  keyGroups,
  keyView,
  missingTexts,
  parseComputer,
  parseSshOverview,
  removeRefusal,
  sshPrompt,
} from "../src/launchpad/ssh-view";
import { inputRefusals } from "../src/ssh-access/access";

// Settings → SSH from your devices, the page's pure part (decision F49): the
// prompt the person gives their own agent names this Environment's page,
// the key and the very labels the page shows, in both languages; every
// refusal has its own sentence beside its field.

const page = await readFile(
  join(import.meta.dir, "..", "src", "launchpad", "index.html"),
  "utf8",
);

test("the laptop handoff carries the Environment recipe without inventing connection parameters", () => {
  for (const locale of ["en", "cs"] as const) {
    for (const organization of ["north", "south"]) {
      const alias = `lazurio.org.${organization}.alex-work`;
      const url = `https://launchpad.alex-work.${organization}.example/settings/ssh`;
      const desktopLink = `codex://settings/connections/ssh/add?${new URLSearchParams({ name: alias, projectPath: "/home/alex/Lazurio Folder", enabled: "true" })}`;
      const prompt = sshPrompt(
        { url, alias, keyPath: `~/.ssh/${alias}-ed25519`, desktopLink },
        messages(locale),
      );
      expect(prompt).toContain(url);
      // Where the Environment serves a local project, it is the default and
      // the remote one comes only on request (Control Plane r122, 9 December
      // 2026); elsewhere (a Team Environment) the prompt stays remote.
      expect(prompt).not.toContain("lazurio device kit");
      const local = sshPrompt(
        {
          url,
          alias,
          keyPath: `~/.ssh/${alias}-ed25519`,
          desktopLink,
          localProject: true,
        },
        messages(locale),
      );
      expect(local).not.toMatch(/\{\w+\}/);
      expect(local).toContain(
        locale === "cs"
          ? `posuď Lazurio-${alias}-2, pak -3`
          : `judge Lazurio-${alias}-2 the same way, then -3`,
      );
      expect(local).toContain(
        locale === "cs"
          ? "místní projekt v ChatGPT Desktopu"
          : "a local ChatGPT Desktop project",
      );
      expect(local).toContain(`~/Lazurio-${alias}`);
      expect(local).toContain(`%USERPROFILE%\\Lazurio-${alias}`);
      expect(local).toContain(
        `ssh -n ${alias} ". ~/.profile >/dev/null 2>&1; lazurio device kit --alias ${alias} --file"`,
      );
      expect(local).toContain(`scp ${alias}:<`);
      expect(local).toContain("lazurio device version");
      const remote = local.indexOf(`](${desktopLink})`);
      const onRequest = local.indexOf(
        locale === "cs"
          ? "Jen když výslovně požádám o vzdálený projekt"
          : "Only if I explicitly ask for a remote project",
      );
      expect(onRequest).toBeGreaterThan(local.indexOf("8. "));
      expect(remote).toBeGreaterThan(onRequest);
      expect(prompt).toContain("Settings → Connections → SSH");
      expect(prompt).toContain(
        locale === "cs" ? "Kliknutí nech na mně" : "Let me click it",
      );
      expect(prompt).toContain(
        locale === "cs"
          ? "kliknout ještě jednou"
          : "click the same link once again",
      );
      expect(prompt).toContain(
        locale === "cs" ? "nikdy SSH alias" : "never the SSH alias",
      );
      expect(prompt).toContain("ChatGPT Desktop");
      expect(prompt).toContain(
        locale === "cs"
          ? "prostě názvem Organizace"
          : "simply name it after the Organization",
      );
      expect(prompt).toContain(
        locale === "cs" ? "osobní projekt" : "personal project",
      );
      expect(prompt).toContain(`~/.ssh/${alias}-ed25519`);
      expect(prompt).toContain(`%USERPROFILE%\\.ssh\\${alias}-ed25519`);
      expect(prompt).toContain("Tailscale");
      expect(prompt).not.toMatch(/\{\w+\}/);
      expect(prompt).not.toContain(
        organization === "north" ? "lazurio.org.south" : "lazurio.org.north",
      );
    }
  }
});

test("the rendered Codex link must match this connection and Folder", () => {
  const base = {
    state: "ready" as const,
    alias: "lazurio.org.north.alex",
    keyPath: "~/.ssh/key",
    config: "Host lazurio.org.north.alex",
    knownHosts: "pin",
  };
  const codex = {
    projectPath: "/home/alex/Lazurio",
    url: "codex://settings/connections/ssh/add?name=lazurio.org.north.alex&projectPath=%2Fhome%2Falex%2FLazurio&enabled=true",
  };
  expect(parseComputer(base)).toEqual(base);
  expect(parseComputer({ ...base, codex })).not.toBeNull();
  expect(parseComputer({ ...base, codex, localProject: true })).not.toBeNull();
  expect(parseComputer({ ...base, localProject: false })).toBeNull();
  expect(parseComputer({ ...base, localProject: "yes" })).toBeNull();
  for (const url of [
    "javascript:alert(1)",
    codex.url.replace("north", "south"),
    `${codex.url}&name=other`,
    codex.url.replace("Lazurio", "Other"),
  ]) {
    expect(parseComputer({ ...base, codex: { ...codex, url } })).toBeNull();
  }
});

test("the page gives an agent one stable element for each block it reads", () => {
  for (const [id, block] of [
    ["ssh-prompt", "prompt"],
    ["ssh-config", "config"],
    ["ssh-known-hosts", "known-hosts"],
  ] as const) {
    expect(page).toMatch(
      new RegExp(`<pre id="${id}" class="ssh-block" data-ssh-block="${block}"`),
    );
    expect(page).toContain(`data-copy="${id}"`);
  }
  for (const id of ["ssh-device", "ssh-key", "ssh-add-submit"])
    expect(page).toContain(`id="${id}"`);
});

test("every refusal has its sentence, beside the field it concerns", () => {
  for (const locale of ["en", "cs"] as const) {
    const copy = messages(locale);
    for (const reason of inputRefusals) {
      const refusal = addRefusal(reason, copy);
      expect(refusal.text).not.toBe(copy.sshAddFailed);
      expect(refusal.field).toBe(
        reason === "invalid-name"
          ? "device"
          : reason === "invalid-added-by"
            ? "form"
            : "publicKey",
      );
    }
    for (const reason of [
      "ssh-directory-unsafe",
      "authorized-keys-symlink",
      "authorized-keys-not-file",
      "authorized-keys-foreign-owner",
      "authorized-keys-too-large",
      "unsupported-platform",
    ]) {
      const refusal = addRefusal(reason, copy);
      expect(refusal.field).toBe("form");
      expect(refusal.text).not.toBe(copy.sshAddFailed);
    }
    expect(addRefusal("something-else", copy)).toEqual({
      field: "form",
      text: copy.sshAddFailed,
    });
    expect(removeRefusal("not-launchpad-key", copy)).toBe(copy.sshRemoveNotOwn);
    expect(removeRefusal("not-found", copy)).toBe(copy.sshRemoveNotFound);
    expect(removeRefusal(undefined, copy)).toBe(copy.sshRemoveFailed);
    const missing = [
      "tailscale-missing",
      "tailscale-failed",
      "tailnet-not-running",
      "no-dns-name",
      "host-key-missing",
      "user-invalid",
    ];
    expect(
      missingTexts(missing, copy).every((line) => !missing.includes(line)),
    ).toBe(true);
  }
});

test("a key the Launchpad added says who added it; one from outside cannot be removed", () => {
  const copy = messages("en");
  const own = {
    origin: "launchpad" as const,
    type: "ssh-ed25519" as const,
    fingerprint: "SHA256:o/4CeG0P+h9I7TE9MUuHkiJxKeDhAX4agiNUhz2gZsM",
    device: "alex-laptop",
    addedBy: "alex",
    added: "2026-10-12",
  };
  expect(keyView(own, copy)).toEqual({
    title: "alex-laptop",
    facts: [
      "Added 2026-10-12 by alex",
      "ssh-ed25519 · SHA256:o/4CeG0P+h9I7TE9MUuHkiJxKeDhAX4agiNUhz2gZsM",
    ],
    fingerprint: own.fingerprint,
    removable: true,
  });
  expect(keyView({ ...own, addedBy: "local" }, copy).facts[0]).toBe(
    "Added 2026-10-12 without a Lazurio account",
  );
  const outside = {
    origin: "outside" as const,
    type: "ssh-ed25519",
    fingerprint: own.fingerprint,
    comment: "ops@provisioning",
  };
  expect(keyView(outside, copy)).toMatchObject({
    title: "ops@provisioning",
    removable: false,
  });
  expect(
    keyView({ ...outside, type: null, fingerprint: null, comment: null }, copy),
  ).toEqual({
    title: copy.sshOutsideUnreadable,
    facts: [],
    fingerprint: null,
    removable: false,
  });
  expect(keyGroups([outside, own])).toEqual({
    devices: [own],
    outside: [outside],
  });
});

test("only an answer of the routes' shape is drawn", () => {
  const answer = {
    kind: "ssh-access",
    supported: true,
    keys: [],
    problem: null,
    computer: { state: "unavailable", missing: ["tailscale-missing"] },
  };
  expect(parseSshOverview(answer)).toEqual(answer as never);
  expect(parseSshOverview({ ...answer, kind: "other" })).toBeNull();
  expect(parseSshOverview({ ...answer, keys: [{ origin: "x" }] })).toBeNull();
  expect(parseSshOverview({ ...answer, computer: null })).toBeNull();
  expect(
    parseSshOverview({
      ...answer,
      keys: null,
      problem: "authorized-keys-symlink",
    }),
  ).toMatchObject({ keys: null, problem: "authorized-keys-symlink" });
});

test("the laptop handoff works inside ChatGPT Desktop's sandbox: ssh runs outside it with approval, Full access is only recommended", () => {
  // On Windows the sandbox runs commands as CodexSandboxOffline, which may not
  // read ~/.ssh and has no network: ssh then reports the alias itself as an
  // unknown host even though Tailscale works (found on a Windows laptop,
  // 2026-12-15). Asking to run ssh outside the sandbox up front makes the
  // setup work in the sandbox; Full access is recommended, never required.
  for (const locale of ["en", "cs"] as const) {
    for (const localProject of [true, false]) {
      const alias = "lazurio.org.north.alex-work";
      const prompt = sshPrompt(
        {
          url: "https://launchpad.alex-work.north.example/settings/ssh",
          alias,
          keyPath: `~/.ssh/${alias}-ed25519`,
          desktopLink: "codex://settings/connections/ssh/add",
          localProject,
        },
        messages(locale),
      );
      const rule = prompt.indexOf(
        locale === "cs"
          ? "schválit zvlášť před spuštěním mimo sandbox"
          : "get separate approval up front",
      );
      expect(rule).toBeGreaterThan(-1);
      // Each command is approved on its own: a lasting approval of the bare
      // prefix would also let `ssh -o ProxyCommand=…` run a local program
      // outside the sandbox (review of #1617).
      expect(prompt).toContain("ssh -o ProxyCommand=…");
      expect(prompt).not.toMatch(/schválím i další|approve further commands/);
      // The rule comes before the first ssh command, not as a fallback.
      expect(rule).toBeLessThan(prompt.indexOf(`ssh ${alias} true`));
      expect(prompt).toContain(
        locale === "cs"
          ? "Bez něj pokračuj s jednotlivým schvalováním, pokud je povolené"
          : "Without it, continue with individual approvals where allowed",
      );
    }
  }
});

for (const locale of ["cs", "en"] as const) {
  const cs = locale === "cs";
  test(`${locale}: the person can check the mode before copying the prompt`, () => {
    const hint = page.indexOf('data-message="sshBeforeCopy"');
    expect(hint).toBeGreaterThan(-1);
    const copy = page.indexOf('id="ssh-prompt-copy"');
    expect(hint).toBeLessThan(copy);
    expect(copy).toBeLessThan(page.indexOf('<pre id="ssh-prompt"'));
    expect(messages(locale).sshBeforeCopy).toMatch(/Codex.*Tailscale/);
  });
  test(`${locale}: both SSH prompts check the mode, network and effective permissions before setup`, () => {
    for (const localProject of [true, false]) {
      const text = sshPrompt(
        {
          url: "https://work.example/settings/ssh",
          alias: "project",
          keyPath: "~/.ssh/project",
          localProject,
        },
        messages(locale),
      );
      const mode = text.indexOf(
        cs
          ? "Vlevo nahoře v aplikaci ChatGPT přepněte na režim Codex."
          : "Switch to Codex at the top left of the ChatGPT app.",
      );
      expect(mode).toBeGreaterThan(-1);
      expect(text).toContain("sandbox_approval: false");
      expect(text).toContain(cs ? "režim nepoznáš" : "cannot infer the mode");
      expect(text).toContain(
        cs ? "odpověz jen touto větou" : "reply with just this sentence",
      );
      expect(text).toContain(
        cs ? "schválení nelze získat" : "approval is unavailable or refused",
      );
      expect(text).toContain(
        cs ? "Počkej na potvrzení" : "Wait for confirmation",
      );
      expect(text).toContain(
        cs ? "nikdy z prvního spojení" : "never from the first connection",
      );
      const network = text.indexOf("Tailscale");
      const access = text.indexOf(cs ? "Plný přístup" : "Full access");
      expect(network).toBeGreaterThan(mode);
      expect(access).toBeGreaterThan(network);
      expect(access).toBeLessThan(text.indexOf("~/.ssh/project"));
      expect(text).toContain(
        cs ? "Pokud u pole zprávy vidíte volbu" : "if you see it",
      );
      expect(text).toContain(cs ? "mimo panel" : "outside the panel");
      expect(text).toContain(
        cs ? "heslo, kód ani token" : "password, code or token",
      );
      expect(text).toContain(cs ? "samostatný profil" : "separate profile");
      if (localProject) {
        expect(text).toContain("sha256sum");
        expect(text).toContain(cs ? "místní úpravy" : "local edits");
        expect(text).not.toMatch(
          /scp project:[^\n]*? (?:<folder>|<složka>)\/AGENTS\.md/,
        );
      }
    }
  });
}
