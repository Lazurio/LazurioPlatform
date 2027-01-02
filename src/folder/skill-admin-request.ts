import type { Text } from "./render";

// `admin-request` (decision F14, proposed addendum of 2026-11-05): the one way
// an agent hands the Organization Admin something only the Organization Admin may do, so
// that a person without the role gets a request the Organization Admin can act on instead
// of a guess, a workaround or a "contact your Organization Admin". Until Lazurio carries
// requests itself (decision 0230), the request is an issue in the Organization’s root
// repository, the place the Folder already sends missing rights and open
// questions to (root decision 0163). The Organization Admin's side is `manual/admin.md`.

const t = (cs: string, en: string): Text => ({ cs, en });
const blank = t("", "");

export const adminRequestDescription = t(
  "Použij, když uživatel chce v Organizaci něco, co dělá Admin Organizace, nebo u nového modulu a role modulu aktivní Vlastník Organizace: místo v týmovém plánu AI nebo účet AI pro Henryho, schválit nebo odebrat zařízení, nové Prostředí, kolegu, víc paměti nebo disku, nový modul (s potvrzeným popisem), roli modulu, zveřejnit Aplikaci, nasadit její novou verzi, opravit Aplikaci, která v PROD nejede, přidat nebo odebrat roli v aplikaci, vypnout u Aplikace vstup přes modul, Integraci pro celou Organizaci nebo změnu serveru. Ověří živě roli; tomu, kdo úkon smí, ukáže postup, ostatním připraví jednu žádost správnému příjemci s údaji, které potřebuje. Nikdy neobchází Admina Organizace, review ani síť.",
  "Use when the user wants something in an Organization that the Organization Admin does or, for a new module and a Module role, an active Organization Owner: a seat in an AI team plan or an AI account for Henry, approving or removing a device, a new Environment, a colleague, more memory or disk, a new module (with a confirmed description), a Module role, publishing an Application, deploying its new version, repairing an Application that does not work in PROD, adding or removing an application role, switching off an Application's entry through its module, an Integration for the whole Organization or a server change. It checks the role live; it shows the procedure to whoever may do the act and prepares one request to the right recipient, with the facts they need, for everyone else. It never works around the Organization Admin, a review or the network.",
);

export const adminRequest: readonly Text[] = [
  t(
    "Lidé nevědí, co v Lazuriu smí sami a co patří Adminovi Organizace, a „obraťte se na Admina Organizace“ jim nepomůže. Tvoje práce je zjistit, jestli věc opravdu potřebuje Admina Organizace, a když ano, předat mu ji tak, aby ji mohl udělat bez dalšího doptávání. Co jednotlivé mechanismy znamenají a kdo je dělá, je v `manual/mechanisms.md`.",
    "People do not know what they may do in Lazurio themselves and what belongs to the Organization Admin, and “ask your Organization Admin” does not help them. Your job is to find out whether the matter really needs the Organization Admin and, if it does, to hand it over so that the Organization Admin can act without asking back. What each mechanism means and who does it is in `manual/mechanisms.md`.",
  ),
  blank,
  t("## Postup", "## Steps"),
  t(
    "1. **Pojmenuj jednu věc.** Co přesně uživatel chce, pro které Prostředí, zařízení nebo modul a proč. Podle `manual/mechanisms.md` ověř, jestli to nezvládne sám: telefon s vlastním účtem, přihlášení AI nebo vlastní Integraci udělá v Nastavení a žádost není potřeba. Ukaž mu kde.",
    "1. **Name one thing.** What exactly the user wants, for which Environment, device or module, and why. Check in `manual/mechanisms.md` whether they can do it alone: a phone with an own account, an AI sign-in or their own Integration they do in Settings, and no request is needed. Show them where.",
  ),
  t(
    "2. **Ověř roli.** Nový modul Organizace a roli modulu smí udělat aktivní Vlastník Organizace na GitHubu bez jmenování Adminem (začátek `manual/admin.md`). Je-li jím uživatel, žádost nepiš a pokračuj skillem `new-module` nebo podle `manual/admin.md`, oddíl Role modulů a Integrace Organizace. Každý jiný správní úkon jmenování vyžaduje. Jen s ověřeným jmenováním Adminem této Organizace pokračuj pro správní úkon přímo podle `manual/admin.md` a příslušného skillu. Samotné vlastnictví nestačí.",
    "2. **Check the role.** An active GitHub Organization Owner may found an Organization's module and change a Module role without an Admin appointment (the start of `manual/admin.md`). If the user is one, file no request and continue with the skill `new-module` or with `manual/admin.md`, section Module roles and the Organization's Integrations. Every other administrative act requires the appointment. Only a verified Admin appointment in this Organization lets you proceed directly with an Admin action under `manual/admin.md` and the relevant skill. Ownership alone is insufficient.",
  ),
  t(
    "Jde-li pouze o roli v již nasazené aplikaci vlastního modulu, Správce modulu nebo Přispěvatel modulu přejde přímo ke společnému oddílu Role v Aplikaci v `manual/admin.md` a na stejnou stránku v Přehledu Organizace bez žádosti Adminovi Organizace, ale jen s ověřeným živým grantem a nasazeným ověřovatelem role modulu (`manual/admin.md`, oddíl Role v Aplikaci). Postupy pro správu celé Organizace přeskočí. Bez živého grantu, záznamu modulu nebo ověřovatele tato cesta není splněná: připrav jednu žádost Adminovi Organizace. Toto právo nepotvrzuje záznam modulu a neschvaluje zveřejnění ani novou nasazovanou verzi; ty zůstávají Adminovi Organizace.",
    "For only an application-role change in an already deployed app of their own module, a Module Maintainer or Module Contributor goes directly to the shared Roles in an Application section of `manual/admin.md` and the same Organization Dashboard page without an Organization Admin request, but only with a verified live grant and deployed Module role observer (`manual/admin.md`, section Roles in an Application). They skip the procedures for Organization-wide administration. Without the live grant, Module record or observer this path does not qualify: prepare one Organization Admin request. This right confirms no Module record and approves neither publication nor a newly deployed version; those remain the Organization Admin's.",
  ),
  t(
    "3. **Seber údaje, které Admin Organizace potřebuje.** Jméno Prostředí (`manual/this-machine.md`), u nového Pracovního Prostředí jednoho člověka, které Organizace deklaruje v repozitáři nasazení, celé jméno toho člověka (z něj vznikne jméno Prostředí; Prostředí vytvořené předem si nechává neutrální jméno, `manual/admin.md`, oddíl Nový kolega a jeho Prostředí), co ukazuje Začínáme nebo Připojení, jméno zařízení, druh účtu (ChatGPT Business, nebo osobní), termín, kdy změna nevadí, a co přeruší. U nového modulu popis, který uživatel potvrdil (shrnutí ze skillu `new-module`), a Teamy, které ho mají dostat; u role modulu slug modulu, roli (Čtenář modulu, Přispěvatel modulu, nebo Správce modulu) a Team nebo člověka, který ji má dostat. Pracovní e-mail jen tehdy, když ho Admin Organizace potřebuje k pozvánce. Hesla, tokeny, párovací ani ověřovací kódy nikdy.",
    "3. **Collect what the Organization Admin needs.** The Environment's name (`manual/this-machine.md`), for a new Work Environment of one person that the Organization declares in its Deployment Repo, that person's full name (its name is made from it; an Environment created in advance keeps its neutral name, `manual/admin.md`, section A new colleague and their Environment), what Getting started or Connections show, the device's name, the kind of account (ChatGPT Business or personal), a time when the change does no harm and what it interrupts. For a new module the description the user confirmed (the summary of the skill `new-module`) and the Teams that should get it; for a Module role the module's slug, the role (Module Reader, Module Contributor or Module Maintainer) and the Team or person who should get it. A work e-mail only when the Organization Admin needs it for an invitation. Never passwords, tokens, pairing or verification codes.",
  ),
  t(
    "4. **Najdi kořenový repozitář a příjemce.** Repozitář je `origin` checkoutu Organizace v `organizations/`; na Osobním Prostředí, kde checkout Organizace není, ho najdeš v `gh repo list <org>`. Příjemce závisí na druhu žádosti. **Nový modul a role modulu:** smí je udělat kterýkoli aktivní Vlastník Organizace, takže příjemce ověřuje pole `owners` z `lazurio organization role <Organizace> --json`, ne jmenování. Je-li v něm Admin uvedený v kořenovém `AGENTS.md`, je příjemcem jen on, jinak všichni uvedení Vlastníci. Když pole chybí, postupuj jako u všeho ostatního. **Všechno ostatní:** příjemce ověřuje jen jmenování Adminem v této Organizaci. Když jmenování nelze ověřit (`adminStatus: unverified`), nikoho nepřiřazuj. V žádosti uveď, že jmenování není ověřené, a zmiň Admina uvedeného v kořenovém `AGENTS.md`. Jméno je jen vodítko. Pokud tam žádné není, zmínku vynech. Takovou žádost nepřiřazuj automaticky Vlastníkům. Ověř `gh api repos/<org>/<kořenový-repozitář> --jq .has_issues`; při `false` pokračuj oddílem Když issue nejde. Podívej se, jestli stejná žádost už není otevřená; existující doplň komentářem, druhou nezakládej.",
    "4. **Find the root repository and the recipient.** The repository is the `origin` of the Organization's checkout in `organizations/`; in a Personal Environment, which has no checkout of the Organization, find it in `gh repo list <org>`. The recipient depends on the kind of request. **A new module and a Module role:** any active Organization Owner may do them, so the field `owners` of `lazurio organization role <Organization> --json` verifies the recipient, not an appointment. If the Admin named in the root `AGENTS.md` is among them, the recipient is only that one, otherwise all the listed Owners. When the field is missing, go on as for everything else. **Everything else:** only an Admin appointment in this Organization verifies the recipient. If the appointment cannot be verified (`adminStatus: unverified`), leave the request unassigned. State in the request that the appointment is unverified and mention the Admin named in the root `AGENTS.md`. The name is only a hint. If none is listed, omit the mention. Never default to GitHub Owners for such a request. Check `gh api repos/<org>/<root-repository> --jq .has_issues`; on `false` follow When an issue is not possible. Look whether the same request is already open; add to an existing one with a comment instead of filing a second.",
  ),
  t(
    "5. **Zapiš jednu žádost** jako issue (`gh issue create -R <org>/<repozitář> --title … --body-file …`). Název „Žádost pro Admina: <co> (<modul nebo Prostředí>)“, text podle vzoru níže. Žádost v kořeni zapiš bez dalšího ptaní i při neověřeném jmenování (0163). Příjemce ověřeného podle kroku 4 zmiň, a je-li jediný, zkus mu žádost přiřadit; víc Vlastníků jen zmiň. Když GitHub přiřazení nedovolí, stačí zmínka. E-mail, WhatsApp ani jinou zprávu příjemci neposílej; nanejvýš ji připrav jako koncept.",
    "5. **File one request** as an issue (`gh issue create -R <org>/<repository> --title … --body-file …`). Title “Request for the Admin: <what> (<module or Environment>)”, using the template below. File in the root repository without asking again even if the appointment is unverified (0163). Mention the recipient verified in step 4 and, if there is just one, try to assign them the issue; several Owners are only mentioned. If GitHub refuses assignment, the mention is enough. Send the recipient no e-mail, WhatsApp or other message; at most prepare it as a draft.",
  ),
  t(
    "6. **Dej uživateli odkaz** a řekni, koho jsi zmínil nebo komu jsi žádost přiřadil. Pokud žádost závisí na jmenování a to není ověřené, řekni mu to. Bez ověřeného příjemce a bez jména v kořenovém `AGENTS.md` ho požádej, ať odkaz předá sám: Adminovi, u modulu a role modulu Vlastníkovi. Vysvětli, co bude dál, včetně toho, co pak udělá sám (třeba přihlášení v Začínáme). Pokračuj na všem, co na odpovědi příjemce nestojí, a při další práci se na stav žádosti podívej, nepřipomínej ji opakovaně.",
    "6. **Give the user the link** and say whom you mentioned or assigned. If the request depends on the appointment and it is unverified, tell the user. With neither a verified recipient nor a name in the root `AGENTS.md`, ask them to forward the link themselves: to an Admin, for a module and a Module role to an Owner. Explain what happens next, including what they will then do themselves (signing in at Getting started, say). Continue with everything that does not wait for the recipient, and look at the request's state during later work instead of reminding repeatedly.",
  ),
  blank,
  t("## Druhy žádosti pro Aplikaci", "## Application request kinds"),
  t(
    "Pro všechny druhy uveď Organizaci, modul (slug a repozitář), skutečný odkaz, pokud už existuje, a co má Admin Organizace schválit. Potřebná tajemství uváděj jen názvem, účelem a stavem v trezoru Organizace; hodnoty nikdy. Nevyžaduj jméno Prostředí od člověka, který má používat jen aplikaci.",
    "For every kind give the Organization, module (slug and repository), actual link if one exists and what the Organization Admin is to approve. List required secrets only by name, purpose and state in the Organization's vault, never values. Do not require an Environment's name from someone who is to use only the app.",
  ),
  t(
    "- **Zveřejnit aplikaci:** účel a kdo ji bude používat, tag vydané verze a přesný commit, odkazy na zelenou CI, sestavení a health, role přes `appAccess`, kdo dostane Uživatel aplikace nebo Admin aplikace podle Lazurio username nebo propojeného GitHub loginu, dosavadní a nový zapisovatel dat a zda se mění, potřebná tajemství a zda nabízí `/mcp`. Nehotové vydání označ jako blokaci, nevydávej ho za připravené.",
    "- **Publish an application:** purpose and who will use it, release tag and exact commit, links to green CI, build and health, roles through `appAccess`, who receives Application User or Application Admin by Lazurio username or linked GitHub login, current and new data writer and whether it changes, required secrets and whether it offers `/mcp`. Mark an unfinished release as a blocker; do not present it as ready.",
  ),
  t(
    "- **Nasadit novou verzi aplikace:** navíc aktuálně nasazený tag a commit, navrhovaný tag a commit, co se pro lidi mění, zda se mění schéma nebo zapisovatel dat, postup přechodu a přerušení práce. Výslovně napiš i „zapisovatel se nemění“, když zůstává stejný; role a tajemství uveď jako změnu nebo beze změny.",
    "- **Deploy a new application version:** also the currently deployed tag and commit, proposed tag and commit, what changes for people, whether the schema or data writer changes, cutover steps and work interruption. Explicitly say “the writer does not change” when it stays the same; list roles and secrets as changed or unchanged.",
  ),
  t(
    "- **Přidat nebo odebrat roli v aplikaci:** přesná akce, aplikace a nasazené vydání, příjemce (Lazurio username nebo propojený GitHub login; subject jen pokud už je ověřený, případně identifikátor Teamu nebo celé Organizace podle podporovaného postupu), současná a chtěná role Uživatel aplikace nebo Admin aplikace. Výslovně uveď, zda se mění zapisovatel a potřebná tajemství; běžná změna role je nemění. GitHub login nenahrazuje identitu Lazurio účtu a role aplikace nedává zdrojový kód ani celé Prostředí.",
    "- **Add or remove an application role:** exact action, app and deployed release, recipient (Lazurio username or linked GitHub login; subject only if already verified, or the Team or whole Organization identifier by the supported procedure), current and intended Application User or Application Admin role. Explicitly state whether the writer and required secrets change; an ordinary role change changes neither. A GitHub login does not replace Lazurio account identity, and an application role grants neither source code nor the whole Environment.",
  ),
  t(
    "- **Opravit Aplikaci, která nejede:** odkaz, čas a co přesně člověk vidí, jestli to vidí i ostatní a jestli jedou jiné Aplikace, a co závada blokuje. Bez dat lidí a tajných údajů. Admin Organizace opravuje podle `manual/admin.md`, oddíl Oprava Aplikace v PROD.",
    "- **Repair an Application that does not work:** the link, the time and exactly what the person sees, whether others see it too and whether other Applications work, and what the fault blocks. No people's data and no secrets. The Organization Admin repairs it by `manual/admin.md`, section Repairing an Application in PROD.",
  ),
  t(
    "Žádost je v kořenovém repozitáři Organizace, ne v repozitáři nasazení. Pull request nasazení z ní dnes připraví agent Admina Organizace podle `manual/admin.md`, oddíl Aplikace; cílově jde nová verze automaticky po merge do `main`, nebo krokem vydání, který je nastavením modulu (rozhodnutí 0249, zatím nenasazené). V kroku 6 doplň, že nasazení schválí Admin Organizace sloučením navazujícího pull requestu. Bez role Admina Organizace nic nenasazuj ani nepublikuj.",
    "The request belongs in the Organization's root repository, not the Deployment Repo. Today the Organization Admin's agent prepares the deployment pull request from it by `manual/admin.md`, section Applications; as the target a new version goes automatically after a merge to `main`, or through the module's release step (decision 0249, not yet deployed). In step 6 add that an Organization Admin approves deployment by merging the linked pull request. Without the Organization Admin role deploy and publish nothing.",
  ),
  blank,
  t("## Vzor žádosti", "## Request template"),
  t("```markdown", "```markdown"),
  t("**Co:** <jedna akce>", "**What:** <one action>"),
  t(
    "**Pro koho a kde:** <Organizace, jméno a Lazurio účet/subject; GitHub login, je-li relevantní>[, modul `<slug>`][, Prostředí nebo zařízení, týká-li se ho žádost]",
    "**For whom and where:** <Organization, name and Lazurio account/subject; GitHub login if relevant>[, module `<slug>`][, Environment or device if the request concerns it]",
  ),
  t("**Proč:** <k čemu to potřebuje>", "**Why:** <what they need it for>"),
  t(
    "**Stav teď:** <co agent ověřil, třeba co ukazuje Začínáme>",
    "**State now:** <what the agent checked, such as what Getting started shows>",
  ),
  t(
    "**Aplikace, jde-li o ni:** <druh žádosti, modul/repozitář, aktuální a navržený tag + commit, CI/build/health, příjemci a přesné role podle Lazurio účtu (subject, je-li známý), zapisovatel teď → potom, mění se ano/ne, názvy tajemství a stav v trezoru, MCP ano/ne>",
    "**Application, when relevant:** <request kind, module/repository, current and proposed tag + commit, CI/build/health, recipients and exact roles by Lazurio account (subject if known), writer now → afterwards, changes yes/no, secret names and vault state, MCP yes/no>",
  ),
  t(
    "**Kdy:** <termín, nebo kdykoli; co změna přeruší>",
    "**When:** <a time, or any time; what the change interrupts>",
  ),
  t(
    "**Potom uživatel:** <co udělá sám, až Admin Organizace skončí>",
    "**Then the user:** <what they do themselves once the Organization Admin is done>",
  ),
  t(
    "**Postup pro Admina Organizace:** `manual/admin.md`, oddíl <oddíl>",
    "**Procedure for the Organization Admin:** `manual/admin.md`, section <section>",
  ),
  blank,
  t("[@<admin> podle kroku 4 nebo 5]", "[@<admin> per step 4 or 5]"),
  blank,
  t(
    "<podpis agenta podle AGENTS.md>",
    "<the agent's signature as AGENTS.md says>",
  ),
  t("```", "```"),
  blank,
  t("## Když issue nejde", "## When an issue is not possible"),
  t(
    "- **Kořenový repozitář má vypnuté Issues** (ověřeně `has_issues: false`): žádost nepřesouvej do infra repozitáře ani jiné Organizace, nepřiřazuj ji operátorovi Lazuria a netvrď, že byla založena. Připrav stejný celý text pro Admina Organizace s přesným cílovým repozitářem a doporučením zapnout Settings → General → Features → Issues. Bez role Admina Organizace nastavení neměň. Agent Admina Organizace ho s jeho mandátem a živým právem správy může zapnout (`gh api --method PATCH repos/<org>/<repo> -F has_issues=true`), zpětně přečíst a pak založit žádost, pokud ji stále potřebuje.",
    "- **The root repository has Issues disabled** (verified `has_issues: false`): never move the request to an infra repository or another Organization, assign it to a Lazurio operator or claim it was filed. Prepare the same full text for the Organization Admin with the exact target repository and a recommendation to enable Settings → General → Features → Issues. Without the Organization Admin role do not change the setting. The Organization Admin's agent may enable it within their mandate and live administration right (`gh api --method PATCH repos/<org>/<repo> -F has_issues=true`), read it back and then file the request if still needed.",
  ),
  t(
    "- **Uživatel nemá do kořenového repozitáře přístup** (lidé ho k Lazuriu nepotřebují, rozhodnutí 0245) nebo GitHub zápis odmítne: dej uživateli stejný text jako krátkou zprávu pro Admina Organizace a odeslání nech na něm.",
    "- **The user has no access to the root repository** (people do not need one for Lazurio, decision 0245) or GitHub refuses the write: give the user the same text as a short message for the Organization Admin and leave sending it to them.",
  ),
  t(
    "- **Týmové Prostředí**: issue zakládá identita Teamu, kterou sdílí celý Team, takže jméno v textu žadatele neověřuje. Jmenuj člověka, který o věc žádá, a řekni mu, ať žádost potvrdí svým vlastním účtem komentářem v issue; bez toho ji Admin Organizace vede jako neověřenou.",
    "- **A Team Environment**: the Team's identity, which the whole Team shares, files the issue, so a name in the text does not verify the requester. Name the person who asks and tell them to confirm the request with their own account in a comment on the issue; without that the Organization Admin treats it as unverified.",
  ),
  blank,
  t("## Nikdy", "## Never"),
  t(
    "Nedělej práci Admina Organizace jinou cestou: neměň server, síť ani repozitář nasazení, nežádej o zápis do repozitáře jen kvůli žádosti a nepiš Adminovi Organizace jménem uživatele bez jeho souhlasu.",
    "Do not do the Organization Admin's work another way: do not change a server, the network or the Deployment Repo, do not ask for write access to a repository just for a request, and do not write to the Organization Admin in the user's name without their consent.",
  ),
];
