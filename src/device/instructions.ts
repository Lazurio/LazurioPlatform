// Shared by the copied prompts, offline setup and live manual. A sandbox
// approval switch describes a capability, not the selected Desktop tab.
export const desktopAccess = {
  cs: [
    "Nejdřív ověř režim aplikace a oprávnění tohoto chatu. V režimu ChatGPT zastav a odpověz jen touto větou: „Vlevo nahoře v aplikaci ChatGPT přepněte na režim Codex.“ Když režim neznáš, nech uživatele ověřit, co je vlevo nahoře. Z údaje sandbox_approval: false režim nepoznáš. Znamená jen zákaz žádostí o schválení mimo sandbox.",
    "V Codexu nejdřív ověř, že síťový klient počítače je připojený ke správné síti. Pro SSH je to dnes Tailscale. Síť Lazurio App slouží jen této aplikaci. Když stav nevidíš, nech ho ověřit uživatele. Při odpojení ho požádej o připojení a počkej. Při nesprávné síti zastav. Síť sám nepřepínej.",
    'Řiď se skutečným přístupem k síti a souborům. Pokud už stačí, pracuj přímo. Když potřebuješ schválení a chat ho umožňuje, nech každý příkaz ssh a scp a každý zápis do ~/.ssh schválit zvlášť před spuštěním mimo sandbox (v Codexu `sandbox_permissions: "require_escalated"` s důvodem). Ve Windows může sandbox skrýt ~/.ssh a ssh pak nepozná alias. Trvalé schválení předpony ssh ani scp nenavrhuj, umožnilo by i spuštění místního programu přes `ssh -o ProxyCommand=…`.',
    "Jen pokud je volba Plný přístup v Codexu dostupná a vypnutá, doporuč ji jednou: „Pokud u pole zprávy vidíte volbu Plný přístup, doporučuji ji zapnout pro méně schvalování. Umožní přístup k internetu a všem souborům počítače.“ Bez něj pokračuj s jednotlivým schvalováním, pokud je povolené. Po odmítnutí nabídku neopakuj. Když chybí potřebné oprávnění a schválení nelze získat, řekni, co je blokované, a zastav. Oprávnění neměň ani neobcházej.",
  ].join("\n\n"),
  en: [
    "First check the app mode and this chat’s permissions. In ChatGPT mode, stop and reply with just this sentence: “Switch to Codex at the top left of the ChatGPT app.” If the mode is unknown, have the user check what the top left shows. You cannot infer the mode from sandbox_approval: false. It only rules out sandbox escalation requests.",
    "In Codex, first check that the computer’s network client is connected to the right network. SSH currently needs Tailscale. The Lazurio App network serves only that app. If you cannot see the status, have the user check it. If disconnected, ask the user to connect and wait. Stop on the wrong network. Never switch networks yourself.",
    'Check actual network and file access. If sufficient, proceed directly. When approval is needed and the chat allows it, get separate approval up front for each ssh or scp command and each write to ~/.ssh outside the sandbox (in Codex, `sandbox_permissions: "require_escalated"` with a reason). On Windows the sandbox can hide ~/.ssh, leaving ssh unable to resolve the alias. Never suggest lasting approval of the ssh or scp prefix. That would also allow local programs to run via `ssh -o ProxyCommand=…`.',
    "Only if Full access is available in Codex and off, recommend it once: “For fewer prompts, I recommend selecting Full access by the message box if you see it. This grants access to the internet and all files on your computer.” Without it, continue with individual approvals where allowed. Do not repeat a declined offer. If required access is missing and approval is unavailable or refused, explain what is blocked and stop. Never change or bypass permissions.",
  ].join("\n\n"),
};

export const loginPath = ". ~/.profile >/dev/null 2>&1;";

// Use the same safeguards for a repeated setup as for a live refresh.
// Older kits have no record of their original bytes.
export function kitCopy(alias: string) {
  const command = `ssh -n ${alias} "${loginPath} lazurio device kit --alias ${alias} --file"`;
  return {
    cs: [
      "Po načtení ~/.profile v Prostředí ověř přes SSH kořen z lazurio device context a revizi z lazurio device version. Při kontrole z živých pokynů použij už načtený kontext. Při stejné nebo vyšší místní revizi nic nepřepisuj. Pokud už místní AGENTS.md existuje, zaznamenej jeho SHA-256 a porovnej alias, kořen a číslo v záhlaví lazurio-pripojeni revize. Jen pro stejné spojení a nižší revizi oznam obě čísla a jednou nabídni obnovu. Bez souhlasu s obnovou, při nejasnosti, symbolickém odkazu nebo jiné neshodě nic neměň. Nastavení SSH ani klíče obnovou neměň.",
      `Pro novou instalaci nebo schválenou obnovu spusť ${command}. Přijmi jen jednu absolutní cestu odpovídající ~/.local/share/lazurio/device-kit/k-<id>/AGENTS.md. Přes scp ${alias}:<vypsaná cesta> <nový dočasný soubor> vytvoř vedle cíle samostatnou kopii. Porovnej SHA-256 zdroje přes SSH (sha256sum) a kopie (Windows Get-FileHash -Algorithm SHA256, Mac shasum -a 256), alias, kořen a přesnou revizi. Při chybě zastav a původní soubor ponech.`,
      "Zachovej místní úpravy. Neznáš-li původní znění nebo se soubor změnil, nech obě verze vedle sebe, ukaž rozdíl a spoj je jen po schválení výsledku uživatelem. Zkontroluj, že výsledek zachovává alias, kořen i novou revizi. Před výměnou vytvoř novou zálohu originálu. Těsně před zápisem znovu ověř, že cíl od prvního čtení zůstal nezměněný nebo stále chybí. Jen pak soubor vlož atomicky, jinak ponech obě verze.",
    ].join(" "),
    en: [
      "Over SSH after loading ~/.profile, check the root from lazurio device context and the revision from lazurio device version. Reuse the current context when checking from live instructions. Leave equal or newer local revisions alone. If a local AGENTS.md exists, record its SHA-256 and compare its alias, root and lazurio-pripojeni revize header number. Only for the same connection and a lower revision, report both numbers and offer a refresh once. Without refresh consent or on uncertainty, a symlink or any other mismatch, change nothing. Leave SSH settings and keys intact during refresh.",
      `For a new installation or approved refresh, run ${command}. Accept only one absolute path matching ~/.local/share/lazurio/device-kit/k-<id>/AGENTS.md. Use scp ${alias}:<printed path> <new temporary file> to make a separate copy beside the target. Compare the source SHA-256 over SSH (sha256sum) with the copy (Windows Get-FileHash -Algorithm SHA256, Mac shasum -a 256), then verify the alias, root and exact revision. Stop on any error.`,
      "Preserve local edits. If the original text is unknown or has been edited, keep both versions side by side, show the diff and merge only after the user approves the result. Check that the result retains the alias, root and new revision. Before replacement, make a fresh backup of the original. Immediately before writing, check that the target is still absent or unchanged since the first read. Only then install the file atomically, otherwise keep both versions.",
    ].join(" "),
  };
}
