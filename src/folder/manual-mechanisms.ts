import { personalAdoptionSince } from "../launchpad/marketplace";
import { type MessageKey, messages } from "../launchpad/messages";
import { folderCzechLabels } from "./held-labels";
import {
  productionAdmin,
  productionApplicationRoles,
  productionMechanisms,
  productionRepair,
} from "./production-applications";
import type { Text } from "./render";

// Two chapters of the agent manual (decision F14) for the agents of people in
// an Organization's Environments, who asked them how Lazurio's mechanisms work
// and got guesses (2026-11-05): `mechanisms.md` explains to every agent what
// each mechanism is, what the person does alone and where, and what only the
// Organization Admin does; `admin.md` holds the Organization Admin's procedures. Both are
// the same on every Machine of one locale, like `lazurio.md`. The Organization
// keeps only its own facts (who its Organization Admins are, its temporary paths) in its
// repository and skills; the product's model lives here, versioned with the
// product, so a customer's copy cannot go stale.
//
// Every label of the Launchpad quoted here comes from its message catalog
// (but for the Czech labels held below), so
// a renamed button renames the manual too (and, through the pinned digest,
// forces a new template revision). Every decision cited is in
// `docs/decision-register.md`; a test checks both.

const t = (cs: string, en: string): Text => ({ cs, en });
const blank = t("", "");

const ucs = folderCzechLabels();
const uen = messages("en");
/** The templates a personal space may adopt, as the Marketplace lists them
 * (`personalAdoptionSince`), by their ids. */
export const personalTemplates = Object.keys(personalAdoptionSince)
  .map((id) => `\`${id}\``)
  .join(", ");

/** A path through the Launchpad, in its own words: Nastavení → Připojení. */
const nav = (...keys: readonly MessageKey[]): Text => ({
  cs: keys.map((key) => ucs[key]).join(" → "),
  en: keys.map((key) => uen[key]).join(" → "),
});
const phonePath = nav("settingsTitle", "connectionsTitle", "phoneTitle");
const computerPath = nav("settingsTitle", "connectionsTitle", "computerTitle");
const computersPath = nav(
  "settingsTitle",
  "connectionsTitle",
  "computersTitle",
);
const aiPath = nav("settingsTitle", "startTitle", "startAiTitle");
const integrationsPath = nav("integrationsTitle");
const recoveryPath = nav("settingsTitle", "recoveryTitle");

/** The labels the chapters quote, for the test that holds them to the
 * Launchpad. */
export const quotedLaunchpadLabels: readonly MessageKey[] = Object.freeze([
  "settingsTitle",
  "connectionsTitle",
  "phoneTitle",
  "phonePair",
  "phoneDevices",
  "phoneRemove",
  "phoneStateTeam",
  "computerTitle",
  "computerConnect",
  "computersTitle",
  "sshTitle",
  "startTitle",
  "startAiTitle",
  "startAiSignInChatgpt",
  "startAiSignInClaude",
  "integrationsTitle",
  "recoveryTitle",
  "appsTitle",
  "appsNewModule",
  "appsMarketplace",
  "marketAppTemplates",
  "marketAdd",
  "filesTitle",
  "accessCheck",
]);

// The one explanation of a module (decision F14, addendum of 2026-11-05),
// shared with the skill `new-module`, so that a person hears the same words
// wherever an agent explains it. It is quoted as what the agent says, so in
// the person's address.
export const moduleSentence: Text = t(
  "Modul je jedna oblast vaší práce, třeba zakázky, web nebo receptury. Drží pohromadě postup, podle kterého agenti pracují, data, se kterými se pracuje, a aplikaci, ve které je vidíte a měníte.",
  "A module is one area of your work, such as orders, the website or recipes. It keeps together the process agents follow, the data the work is about, and the app in which you see and change it.",
);
export const moduleWebsiteExample: Text = t(
  "Příklad, který má každá firma, je web: postup říká, jak se píšou texty a jaké jsou barvy, data jsou stránky, texty a obrázky a aplikace je web sám a jeho náhled. Proto stačí agentovi poslat snímek obrazovky a napsat „oprav tuhle větu“: modul webu mu řekne, kde text leží a jak změnu publikovat.",
  "The example every company has is its website: the process says how the texts are written and which colours are used, the data is the pages, texts and images, and the app is the website itself with its preview. That is why it is enough to send the agent a screenshot and write “fix this sentence”: the website's module tells it where the text lies and how to publish the change.",
);

// Two questions with two authorities. GitHub decides who founds an
// Organization's module (F52, point 1 of its addendum of 2026-10-14) and who
// changes the access to its repository (0186, and 0231 until it is deployed):
// an active Organization Owner, whom an agent can verify live. The Admin's
// administrative acts (0245) need an appointment, which no deployed authority
// answers yet. Asking for the appointment in the first case stopped everyone
// (#1863); taking ownership for it in the second would widen the Admin role.

export const roleCheck: readonly Text[] = [
  t(
    "**O čem rozhoduje GitHub: založení modulu Organizace a role modulu, tedy přístup k jeho repozitáři.** Smí je aktivní Vlastník Organizace na GitHubu a jmenování Adminem se u nich neověřuje (rozhodnutí 0186, F52). Ověř ho živě: `lazurio organization role <Organizace> --json` vrátí `role: organization-owner` a `verified: true`. Vlastník se tím nestává Adminem a žádný jiný úkon z toho neplyne. Kdo Vlastníkem není, o úkon ho požádá. Když GitHub neodpoví, zastav a zkus to později.",
    "**What GitHub decides: founding an Organization's module and a Module role, that is access to its repository.** An active GitHub Organization Owner may do both, and no Admin appointment is checked for them (decisions 0186, F52). Verify it live: `lazurio organization role <Organization> --json` answers `role: organization-owner` and `verified: true`. This does not make the Owner an Admin, and no other act follows from it. Whoever is no Owner asks one for it. When GitHub does not answer, stop and try later.",
  ),
  blank,
  t(
    "**O čem rozhoduje jmenování Adminem: všechny ostatní správní úkony**, třeba zařízení, Prostředí, poskytovatelé AI, role v Aplikaci, nasazení a vstup na servery. Pro ně platí zbytek tohoto oddílu.",
    "**What the Admin appointment decides: every other administrative act**, such as devices, Environments, AI providers, roles in an Application, deployment and entry to servers. The rest of this section is about them.",
  ),
  blank,
  t(
    "Roli ověř živě pro nasazenou autoritu Organizace, nikdy podle jména, persony ani souboru v repozitáři. Následující příkazy ověřují jen dosavadní autoritu `owner`: aktivního Vlastníka Organizace na GitHubu. Neověřují jmenovaného Admina Organizace při autoritě `admin`. `<org>` je GitHub organizace kořenového repozitáře Organizace (`git -C organizations/<složka> remote get-url origin`):",
    "Check the role live for the Organization's deployed authority, never by a name, persona or repository file. The commands below verify only the current `owner` authority: an active GitHub Organization Owner. They do not verify an appointed Organization Admin under `admin` authority. `<org>` is the GitHub organization of the Organization's root repository (`git -C organizations/<folder> remote get-url origin`):",
  ),
  blank,
  t(
    "**Autorita `admin`: zatím blokovaná cesta.** Rozhoduje účinná role jednajícího Lazurio účtu, nikoli členství na GitHubu. Tento manuál zatím nemá podporovaný konkrétní postup jejího živého ověření a přihlášení bez GitHubu dosud neexistuje. Neprováděj touto cestou správu Organizace, dokud není doložené nasazené přihlášení a podporované živé ověření účinné role pro konkrétní Lazurio subject. Nepředpokládej ji z deklarace, starého tokenu ani výpisu Vlastníků GitHubu a nevymýšlej náhradní API nebo přihlášení. Uveď blokaci, ne tvrzení, že je člověk Člen Organizace bez práv.",
    "**Authority `admin`: currently blocked.** The acting Lazurio account's effective role decides, not GitHub membership. This manual does not yet have a supported concrete live-verification procedure for that role, and sign-in without GitHub does not exist yet. Perform no Organization administration by this path until deployed sign-in and a supported live check of the effective role for the exact Lazurio subject are evidenced. Never infer it from a declaration, old token or GitHub Owners list, and invent no substitute API or sign-in. Report the blocker instead of claiming the person is an Organization Member without rights.",
  ),
  blank,
  t("```sh", "```sh"),
  t(
    "gh api user/memberships/orgs/<org> --jq '.role + \" \" + .state'   # admin active = aktivní Vlastník Organizace na GitHubu",
    "gh api user/memberships/orgs/<org> --jq '.role + \" \" + .state'   # admin active = an active GitHub Organization Owner",
  ),
  t(
    "gh api 'orgs/<org>/members?role=admin' --jq '.[].login'          # Vlastníci pro autoritu owner",
    "gh api 'orgs/<org>/members?role=admin' --jq '.[].login'          # Owners for owner authority",
  ),
  t("```", "```"),
  blank,
  t(
    "Vlastník Organizace schvaluje hranice důvěry a jmenuje Admina v repozitáři nasazení (0245). Cílově jmenování potvrdí v Lazuriu a účinnou roli ověří dveře dané Organizace pro konkrétní účet (0254). Kromě dvou úkonů, o kterých rozhoduje GitHub, vlastnictví samo neopravňuje ke správním úkonům ani ke vstupu do Prostředí. Příkaz `lazurio organization role <Organizace>` uvádí vlastnictví jako `organization-owner`. Pole `owners` uvádí viditelné Vlastníky. `adminStatus: unverified` znamená, že jmenování nebylo ověřeno. Ani `verified: true` u role na GitHubu je nepotvrzuje. Při neověřeném jmenování žádný z ostatních správních úkonů neprováděj. Týmová identita nikdy není Adminem. Jména v AGENTS.md jsou vodítko. Správní stanoviště vyžaduje samostatnou schválenou výjimku. Vlastníky ověř bez ohledu na typ účtu.",
    "The Organization Owner approves trust boundaries and appoints an Admin in the Deployment Repo (0245). In the target model the Owner confirms the appointment in Lazurio and the Organization's door verifies the acting account's effective role (0254). Beyond the two acts GitHub decides, ownership alone authorizes neither administrative actions nor Environment entry. `lazurio organization role <Organization>` reports ownership as `organization-owner`. The `owners` field lists visible Owners. With `adminStatus: unverified` the appointment is unknown even if the GitHub role has `verified: true`. Perform none of the other Admin actions without a verified appointment. A Team identity is never an Admin. Names in AGENTS.md are hints. An administrative station requires a separate approved exception. Verify Owners regardless of account type.",
  ),
];

export const mechanismsIntegrations: Text = t(
  `Integrace jsou aplikace připojené k tomuto Prostředí (pošta, kalendář, chat, CRM…). Vlastní účty připojuje uživatel sám na stránce ${integrationsPath.cs}; každé Prostředí drží svá přihlášení a na Týmovém Prostředí je používá celý Team. Integraci pro celou Organizaci (sdílená schránka, účet Organizace v Composiu, firemní MCP server) zařizuje Admin Organizace. Připojená aplikace není souhlas s Publikací. Podrobnosti jsou v \`manual/working-here.md\`, oddíl Integrace.`,
  `Integrations are the applications connected to this Environment (mail, calendar, chat, CRM…). The user connects their own accounts alone in ${integrationsPath.en}; each Environment holds its own sign-ins, and in a Team Environment the whole Team uses them. An Integration for the whole Organization (a shared mailbox, the Organization's Composio account, a company MCP server) is the Organization Admin's. A connected application is not consent to Publication. Details are in \`manual/working-here.md\`, section Integrations.`,
);
// A Sensitive Environment's manual says, in place of the paragraph above,
// that it has none (Machines plan LZD-0059).
export const sensitiveMechanismsIntegrations: Text = t(
  "Integrace jsou aplikace připojené k Prostředí (pošta, kalendář, chat, CRM…). Toto Citlivé Prostředí žádné nemá a nepřipojují se do něj: agenti tu pracují jen s produkčními Aplikacemi Organizace cestou Prostředí a se soubory, které uživatel nahraje v prohlížeči.",
  "Integrations are the applications connected to an Environment (mail, calendar, chat, CRM…). This Sensitive Environment has none and none are connected to it: agents here work only with the Organization's production Apps by the Environment's route and with the files the user uploads in the browser.",
);
// How a colleague asks the Organization Admin: one request as an issue in
// the Organization's root repository. A Sensitive Environment writes nothing
// to GitHub, so its agent prepares the request for the person instead.
export const adminRequestWay: Text = t(
  "Při přípravě žádosti agent ověří, že věc opravdu patří Adminovi Organizace, sebere údaje, které Admin Organizace potřebuje, a zapíše jednu žádost jako issue do kořenového repozitáře Organizace se zmínkou Adminů Organizace; žádost o nový modul nebo roli modulu patří aktivním Vlastníkům Organizace. Hesla, tokeny ani kódy do ní nepatří. Uživateli dá odkaz a řekne, co bude dál. Když uživatel do kořenového repozitáře nemá přístup, připraví mu krátký text pro Admina Organizace a odeslání nechá na něm. Cílově se žádosti podávají přímo v Lazuriu a dostanou se k Adminům Organizace (rozhodnutí 0230, zatím nenasazené).",
  "When preparing a request, the agent checks that the matter really is the Organization Admin's, collects what the Organization Admin needs and files one request as an issue in the Organization's root repository, mentioning the Organization Admins; a request for a new module or a Module role goes to the active Organization Owners. Passwords, tokens and codes do not belong in it. It gives the user the link and says what happens next. When the user has no access to the root repository, it prepares a short text for the Organization Admin and leaves sending it to the user. As the target, requests are made right in Lazurio and reach the Organization Admins (decision 0230, not yet deployed).",
);

export const sensitiveAdminRequestWay: Text = t(
  "Z tohoto Citlivého Prostředí žádost na GitHub nezapisuješ. Ověř, že věc opravdu patří Adminovi Organizace, a připrav uživateli krátký text žádosti s údaji, které Admin Organizace potřebuje, bez hesel, tokenů, kódů a dat, která patří jen sem. Podá ji uživatel sám nebo z Pracovního Prostředí. Cílově se žádosti podávají přímo v Lazuriu a dostanou se k Adminům Organizace (rozhodnutí 0230, zatím nenasazené).",
  "From this Sensitive Environment you write no request to GitHub. Check that the matter really is the Organization Admin's and prepare a short request text for the user with what the Organization Admin needs, without passwords, tokens, codes and the data that belong only here. The user files it themselves or from a Work Environment. As the target, requests are made right in Lazurio and reach the Organization Admins (decision 0230, not yet deployed).",
);

export const mechanisms: readonly Text[] = [
  t(
    "Nejdřív ověř, co je skutečně nasazené. Návrh ani rozhodnutý cíl neslibuj jako dostupnou funkci. Účty a připojení najdeš v `manual/this-machine.md`, role v `manual/roles.md`.",
    "Verify what is deployed before promising a feature. Distinguish proposals and agreed targets from live behavior. See `manual/this-machine.md` for accounts and connections and `manual/roles.md` for roles.",
  ),
  t(
    "Služby serveru jsou součástí serveru Organizace. Nejsou Prostředím a nezabírají slot. Vstupují k nim jen Admini Organizace (rozhodnutí 0209). Nové Prostředí, jeho přidělení člověku, víc paměti nebo disku a jeho zrušení zařizuje Admin Organizace. Uživatel ani jeho agent na serveru nic nemění.",
    "Server services are part of the Organization's server. They are not an Environment and take no slot. Only Organization Admins may enter (decision 0209). The Organization Admin creates Environments, assigns them to people, adds memory or disk space and removes Environments. Neither the user nor their agent changes anything on the server.",
  ),
  blank,
  t(
    `Co člověk v Prostředí nastavuje sám, najde v Nastavení (ozubené kolo vedle názvu Prostředí): ${ucs.startTitle}, ${ucs.connectionsTitle}, ${ucs.toolsTitle}, ${ucs.integrationsTitle}, ${ucs.filesTitle} a ${ucs.recoveryTitle}. Když Prostředí nefunguje, začni v ${recoveryPath.cs} (rozhodnutí 0166); co se tam nespraví, patří Adminovi Organizace.`,
    `What a person sets up alone is in Settings (the gear beside the Environment's name): ${uen.startTitle}, ${uen.connectionsTitle}, ${uen.toolsTitle}, ${uen.integrationsTitle}, ${uen.filesTitle} and ${uen.recoveryTitle}. When the Environment does not work, start in ${recoveryPath.en} (decision 0166); what you cannot repair belongs to the Organization Admin.`,
  ),
  blank,

  t("## Moduly", "## Modules"),
  moduleSentence,
  t(
    "Vývoj popisují `README.md` a `AGENTS.md` Aplikace. Skilly patří výhradně do kořene Organizace. Přístup k postupu nikdy nedává práva v Aplikaci.",
    "The Application’s `README.md` and `AGENTS.md` cover development. Skills belong exclusively to the Organization root. A procedure grants no Application rights.",
  ),
  t("### Kde leží data", "### Where the data lives"),
  t(
    "Generace aplikace `app/v<N>` neříká kvalitu ani stáří, ale kde leží data. Čísla jsou pro agenty a IT; lidem řekni, kde data leží.",
    "The app's generation `app/v<N>` says neither quality nor age but where the data lives. The numbers are for agents and IT; tell people where the data lives.",
  ),
  blank,
  t(
    "| Generace | Kde leží data | Kdy |",
    "| Generation | Where the data lives | When |",
  ),
  t("| --- | --- | --- |", "| --- | --- | --- |"),
  t(
    "| `app/v1` | Obsah je součástí aplikace. | Modul bez vlastních záznamů, třeba Design System nebo Prezentace. |",
    "| `app/v1` | The content is part of the app. | A module without records of its own, such as a Design System or Presentations. |",
  ),
  t(
    "| `app/v2` | Obsah leží vedle aplikace ve stejném repozitáři, v `data/v2/`, s pevnou strukturou. | Hodně obsahu, který se mění občas a upravují ho agenti, třeba dokumentace. |",
    "| `app/v2` | The content lies beside the app in the same repository, in `data/v2/`, with a fixed structure. | Much content that changes now and then and that agents edit, such as documentation. |",
  ),
  t(
    "| `app/v3` | Záznamy leží ve vlastním datovém repozitáři `<slug>-data` (repository-db), připojeném jako `db/`. Změny dat jsou koncepty, které člověk Publikuje, a data mohou mít jiné přístupy než aplikace. | Záznamy se mění denně a je potřeba historie a schvalování. Výchozí volba pro nový modul s daty. |",
    "| `app/v3` | The records lie in a data repository of their own, `<slug>-data` (repository-db), mounted as `db/`. Data changes are drafts a person Publishes, and the data may have other access than the app. | Records change daily and history and approval are needed. The default for a new module with data. |",
  ),
  t(
    "| `app/v4` | Záznamy leží v databázi Dolt ve Službách serveru Organizace (rozhodnutí 0209, zatím nenasazené). Na GitHubu je aplikace, postup a schéma, řádky ne. | Mnoho lidí zapisuje současně, přístup se liší uvnitř dat, osobní údaje se musí dát smazat nebo zapisuje služba zvenku. |",
    "| `app/v4` | The records lie in a Dolt database in the Organization's Server services (decision 0209, not yet deployed). On GitHub are the app, the process and the schema, not the rows. | Many people write at once, access differs within the data, personal data must be deletable, or an outside service writes. |",
  ),

  t(
    "### Jak modul vzniká a mění se",
    "### How a module comes to be and changes",
  ),
  t(
    `Nový modul připrav skillem \`new-module\` (${ucs.appsNewModule}). Existující měň v původním repozitáři podle \`module-standard\`. Sdílené postupy udržuj v kořeni Organizace.`,
    `Use \`new-module\` for a new module (${uen.appsNewModule}). Change an existing one in its original repository using \`module-standard\`. Maintain shared procedures in the Organization root.`,
  ),
  blank,
  t(
    `Hotový základ nabízí ${ucs.appsMarketplace}, v Lazuriu ${ucs.marketAppTemplates}: „${ucs.marketAdd}“ předá agentovi přesné zadání a převzetí jde podle \`docs/adoption.md\` šablony přesně z commitu vydání. Šablona se přidá jako soukromá kopie: v Organizaci je to vlastní modul Organizace, v osobním prostoru osobní modul člověka, který nepatří žádné Organizaci. Do osobního prostoru jdou zatím jen šablony ${personalTemplates}, stejným převzetím podle části pro osobní prostor (rozhodnutí 0261); ostatní jen do Organizace.`,
    `A ready base comes from the ${uen.appsMarketplace}, in Lazurio ${uen.marketAppTemplates}: “${uen.marketAdd}” hands the agent an exact brief, and the adoption follows the template's \`docs/adoption.md\` from exactly the release's commit. A template is added as a private copy: in an Organization it is the Organization's own module, in a personal space the person's own personal module, which belongs to no Organization. Into a personal space only the templates ${personalTemplates} go for now, by the same adoption following its part for the personal space (decision 0261); the others only into an Organization.`,
  ),

  t(
    "### Kdo modul dostane a jak se k němu dostane",
    "### Who gets a module and how it arrives",
  ),
  t(
    `Pro zdrojový kód rozhodují živá práva GitHubu podle \`manual/roles.md\`. Ověř účet a konkrétní repozitář. Osobní modul nepatří do Organizace. Po ztrátě přístupu může synchronizace v Pracovním Prostředí po dvou průkazných kontrolách odstranit i místní práci a worktrees (F72). Změny průběžně pushuj. Stav ukáže ${ucs.accessCheck} v ${ucs.appsTitle}. Nikdy neodstraňuj kopii na základě chyby přístupu sám.`,
    `For source code check live GitHub rights under \`manual/roles.md\` for this account and repository. Keep personal modules outside Organizations. Following loss of access, Work Environment sync may remove local work and worktrees after two conclusive checks (F72). Push regularly. Check ${uen.accessCheck} in ${uen.appsTitle}. Never delete a checkout yourself on an access error.`,
  ),
  blank,
  t(
    `Kdo přístup dostane, tomu Lazurio modul doručí samo. Synchronizace obsahu běží při startu Launchpadu a pak každou hodinu, jako první část \`lazurio update\` a na vyžádání příkazem \`lazurio organization sync\` (rozhodnutí 0212). Modul nebo jeho datový repozitář, ke kterému identita tohoto Prostředí nově dosáhne, naklonuje, a modul se pak objeví v ${ucs.appsTitle}, obvykle do hodiny od udělení přístupu a merge jeho slotu; je to pokus, ne záruka. Nedoručí ho na Týmové Prostředí, jehož obsah připravuje hosting, nedoručí slot s přístupem \`restricted\` nebo \`private\` ani nic pod ním a nedoručí nic z Organizace, jejíž kořenový checkout synchronizace nechala zablokovaný (\`manual/troubleshooting.md\`).`,
    `Whoever gets access gets the module from Lazurio by itself. Content synchronization runs when the Launchpad starts and then every hour, as the first part of \`lazurio update\` and on request with \`lazurio organization sync\` (decision 0212). It clones a module or its data repository that this Environment's identity can newly read, and the module then appears in ${uen.appsTitle}, usually within an hour of the grant and the merge of its slot; that is an attempt, not a guarantee. It does not deliver to a Team Environment, whose content the hosting prepares, it does not deliver a slot with the access \`restricted\` or \`private\` or anything below one, and it delivers nothing of an Organization whose root checkout the synchronization left blocked (\`manual/troubleshooting.md\`).`,
  ),
  blank,
  t("### Modul, Soubory a Integrace", "### Modules, Files and Integrations"),
  t(
    `Modul je sdílená oblast práce: má historii a sdílí se podle přístupů. **${ucs.filesTitle}** (\`~/Documents/\`) jsou pracovní stůl agentů v jednom Prostředí: s dalšími Prostředími se nesdílí a nezálohují se, takže co má sdílet tým nebo přežít Prostředí, patří do modulu. **Integrace** je cizí aplikace, kterou agent používá zvenku a do jejího kódu nevidí. Vlastní modul se vyplatí, když Organizace chce vlastní postup a aplikaci; Integrace, když se cizí aplikace používá z velké části.`,
    `A module is a shared area of work: it has a history and is shared by access. **${uen.filesTitle}** (\`~/Documents/\`) are the agents' desk in one Environment: they are not shared with other Environments and are not backed up, so what a team should share or what must outlive the Environment belongs in a module. **An Integration** is someone else's app that the agent uses from outside, without seeing its code. A module of its own pays off when the Organization wants its own process and app; an Integration, when another app is used for most of the work.`,
  ),
  blank,
  t(
    `Řádná pravidelná záloha Prostředí mimo server zatím není. Ruční nebo jednorázové kopie, které u jednotlivých Organizací vznikly (třeba před výměnou disku), jsou dočasná opatření, ne vzor: nekopíruj je jako postup a neber je jako cílový stav, ten určí plán vývoje Lazuria.`,
    `A regular off-server backup of Environments does not exist yet. Manual or one-time copies made for single Organizations (for example before a disk replacement) are temporary measures, not a pattern: do not copy them as a procedure or take them for the target state, which Lazurio's development plan will set.`,
  ),
  blank,
  t("## Integrace", "## Integrations"),
  mechanismsIntegrations,
  blank,

  t("## Přihlášení k AI", "## AI sign-in"),
  t(
    "V Prostředí může být u každého povoleného poskytovatele AI přihlášený nejvýše jeden účet. Claude, Codex a Antigravity mohou být přihlášení současně. Použij jen oficiální přihlášení CLI pro Codex, Claude nebo Antigravity, pokud je v Prostředí dostupné a povolené. Při změně účtu se uživatel ručně odhlásí jen u daného poskytovatele a přihlásí se jiným účtem. Nikdy ho nepřepínej ani neodhlašuj za něj.",
    "Each Environment allows one active account per permitted AI provider. Claude, Codex and Antigravity can all be signed in at once. Use only the official CLI sign-in for Codex, Claude or Antigravity where available and permitted. To change accounts, the user signs out of that provider manually and signs in again. Other providers stay signed in. Never switch accounts or sign the user out for them.",
  ),
  blank,
  t(
    `- **Přihlášení** najde uživatel v ${aiPath.cs}. Pro ChatGPT zvolí „${ucs.startAiSignInChatgpt}“, pro Claude „${ucs.startAiSignInClaude}“. Místo v týmovém plánu přiděluje Admin Organizace. Když přihlášení nejde ověřit, řekni to uživateli a nepoužívej jiný účet.`,
    `- **Sign-in** is in ${aiPath.en}. Choose “${uen.startAiSignInChatgpt}” for ChatGPT or “${uen.startAiSignInClaude}” for Claude. The Organization Admin assigns team seats. If you cannot verify sign-in, tell the user and leave the account unchanged.`,
  ),
  t(
    "- **Henry Organizace** bere AI z vlastního účtu, který platí Organizace, nikdy z předplatného člověka ani z účtu Admina Organizace (rozhodnutí 0169, dodatek z 6. 12. 2026). Přihlásí ho odpovědný Admin Organizace v Henryho Prostředí; do té doby jsou automatizace vypnuté. V Týmovém Prostředí platí limit jednoho účtu u každého poskytovatele pro celý Team (rozhodnutí 0181).",
    "- **The Organization's Henry** takes AI from his own account paid for by the Organization, never from a person's subscription or the Organization Admin's account (decision 0169, amendment of 2026-12-06). The responsible Organization Admin signs it in in Henry's Environment; until then the automations stay off. In a Team Environment, the limit of one account per provider applies to the whole Team (decision 0181).",
  ),
  blank,
  t("## Telefon a počítač", "## Phone and computer"),
  t(
    `- **Telefon s vlastním účtem ChatGPT** (Plus a vyšší, nebo Business, stejný účet jako Codex v Prostředí) spáruje člověk sám tam, kde ho Lazurio nabízí: ${phonePath.cs} → ${ucs.phonePair}, v aplikaci ChatGPT Codex → Přidat počítač a naskenovat QR kód (rozhodnutí 0215). Párování jde jen tam, kde Lazurio v Prostředí rozpozná funkci vzdáleného ovládání; jinak ho stránka ukáže jako nedostupné. Telefon nepotřebuje Tailscale ani heslo. Odebere ho v seznamu ${ucs.phoneDevices} tlačítkem ${ucs.phoneRemove}.`,
    `- **A phone with an own ChatGPT account** (Plus or higher, or Business, the same account as Codex in the Environment) the person pairs alone where Lazurio offers it: ${phonePath.en} → ${uen.phonePair}, then in the ChatGPT app Codex → Add a computer and scan the QR code (decision 0215). Pairing works only where Lazurio detects the remote-control feature in the Environment; otherwise the page shows it as unavailable. The phone needs neither Tailscale nor a password. They remove it in the list ${uen.phoneDevices} with ${uen.phoneRemove}.`,
  ),
  t(
    `- V Týmovém Prostředí stránka hlásí „${ucs.phoneStateTeam}“`,
    `- In a Team Environment the page says “${uen.phoneStateTeam}”`,
  ),
  t(
    "- **V osobním tailnetu Lazuria** (Osobní Prostředí mimo Conglomerate, `manual/lazurio.md`) může uživatel na schváleném telefonu i počítači otevřít webový Chat přes systémový Tailscale bez párování T3. Lazurio App tam, kde je dostupná (na telefonu od iOS 17 nebo na Androidu), přenáší přes svůj uzel jen vlastní provoz. I se starším telefonem nebo bez počítače může uživatel telefon samostatně spárovat přes vlastní účet ChatGPT jako výš.",
    "- **In Lazurio's personal tailnet** (a Personal Environment outside a Conglomerate, `manual/lazurio.md`) the user can open web Chat through system Tailscale on an approved phone or computer without T3 pairing. Where available, Lazurio App (on phones, iOS 17 or later or Android) carries only its own traffic through its node. Even with an older phone or without a computer, the user can separately pair the phone through their own ChatGPT account as described above.",
  ),
  t(
    `- **Počítač** s ChatGPT Desktopem připojí člověk v ${computerPath.cs} → ${ucs.computerConnect}: dostane prompt pro agenta na svém počítači. ${ucs.sshTitle} je pokročilá možnost.`,
    `- **A computer** with ChatGPT Desktop the person connects in ${computerPath.en} → ${uen.computerConnect}: they get a prompt for the agent on their computer. ${uen.sshTitle} is an advanced option.`,
  ),
  t(
    `- Přístup k počítači řídí člověk v Lazurio App. Ověř dostupnost pro jeho Prostředí v ${computersPath.cs}.`,
    `- The person controls computer access through Lazurio App. Check availability for their Environment in ${computersPath.en}.`,
  ),
  blank,
  t("## Zařízení a síť", "## Devices and the network"),
  t(
    "Připojení a pravidla sítě ověř v `manual/this-machine.md`. Stav schvalování zařízení ověř u Organizace. Používej jen povolené cesty. Nezapínej ani nevypínej jinou síť.",
    "See `manual/this-machine.md` for device and network rules. Verify device approval with the Organization. Use only authorized routes. Never switch networks.",
  ),
  blank,
  ...productionMechanisms,
  blank,

  t("## Změny serverů a Prostředí", "## Changes to servers and Environments"),
  t(
    "Změny serverů a Prostředí vyžadují PR v soukromém repozitáři nasazení. Člen použije žádost pro Admina. Ověř plán CI, nezávislý posudek, sloučení oprávněným člověkem a jeho zvláštní souhlas v GitHub Environment. Změnu provádí runner, nikdy ručně. Výjimkou je oprava Aplikace v PROD Adminem Organizace (`manual/admin.md`). Potvrzení v Lazuriu ani samotný commit nestačí. Změny hranic důvěry schvaluje Vlastník Organizace. Ověř nasazené brány a rozsah případného stálého souhlasu pro verze (0205, 0245).",
    "Server and Environment changes require a private Deployment Repo PR. Members use an Admin request. Verify the CI plan, independent review, merge by an authorized human and separate GitHub Environment approval. The runner applies changes. Never edit manually. The exception is the Organization Admin's repair of an Application in PROD (`manual/admin.md`). Neither a Lazurio confirmation nor a commit suffices. Trust boundaries require Organization Owner approval. Verify deployed gates and any standing release consent (0205, 0245).",
  ),
  t(
    "Členství, role, Teamy a zařízení v `infra` mění PR Vlastníka. Jeho agent pod jeho účtem jedná za něj. Henry smí nezávisle posoudit a po sloučení nasadit v mezích bran, případně ho zastupuje Henry integrátora. Ostatní agenti přístup jen navrhují. Ověř pravidla i tam, kde je GitHub nevynucuje (0250).",
    "Membership, roles, Teams and devices in `infra` require an Owner PR. An agent under the Owner’s account acts for that Owner. Henry may independently review and deploy after merge within the applicable gates, with the integrator’s Henry as substitute. Other agents only propose access. Check policy even where GitHub does not enforce it (0250).",
  ),
  blank,
  t(
    "Při pouhém provozu serverů (0255) provozovatel ani jeho agenti nikdy neschvalují. Provozovatel nemá roli v Organizaci, nepoužívá účet Vlastníka ani nečte data. Přístup navrhne jen na žádost Vlastníka. Vlastníka přiřadí a požádá o posudek každého svého PR. Vlastník schválí přesný commit osobně nebo na výslovný pokyn svým agentem s uvedením pokynu, jen u cizí práce. Slučuje Vlastník. Jeho vlastní PR posoudí jiný Vlastník nebo vlastní Henry, bez obou platí výjimka 0255 pro jediného Vlastníka. Provozovatel ověří nasazení a zapíše výsledek do PR i provozní issue. Servisní vstup vyžaduje pozvání Vlastníka, zaznamenaný souhlas člověka a účel (0247). Nouzově smí jen zastavit škodu schválenou zaznamenanou cestou podle 0205 a 0247. Nemění lidi, zařízení ani data, nevrací verzi. Ihned oznámí zásah Vlastníkům i Adminům, zapíše ho a opravu předloží PR.",
    "For server-only operation (0255) neither operator nor operator agents ever approve. The operator has no Organization role, uses no Owner account and reads no data repositories. Propose access only on Owner request. Assign and request Owner review on every operator PR. The Owner approves the exact commit personally or by an explicitly instructed agent stating that instruction, only on another author’s PR. The Owner merges. Another Owner or the Organization’s own Henry reviews Owner PRs. If neither exists the sole Owner exception in 0255 applies. The operator verifies deployment and records results in the PR and standing operations issue. Service entry requires Owner invitation, recorded user consent and purpose (0247). Emergencies permit only stopping harm via approved recorded routes under 0205 and 0247. Never change people, devices or data or roll back. Immediately notify Owners and Admins, record the intervention and propose a fix by PR.",
  ),
  blank,
  t(
    `Vlastní účty najde uživatel v ${integrationsPath.cs}, obnovu v ${recoveryPath.cs}. Pro změny zařízení, přístupů, služeb nebo kapacity ověř postup v \`manual/admin.md\`.`,
    `The user manages personal connections in ${integrationsPath.en} and recovery in ${recoveryPath.en}. For devices, access, services or capacity see \`manual/admin.md\`.`,
  ),
  t("## Jak požádat Admina Organizace", "## How to ask the Organization Admin"),
  adminRequestWay,
];

export const organizationAdmin: readonly Text[] = [
  t(
    "Nejdřív ověř roli. Při nejasnosti zastav a předej žádost oprávněnému Adminovi.",
    "Check the role first. If uncertain stop and route the request to an authorized Admin.",
  ),
  blank,
  ...roleCheck,
  blank,
  t("## Kde Admin Organizace pracuje", "## Where the Organization Admin works"),
  t(
    "Správní stanoviště je výslovně určené Pracovní Prostředí Admina Organizace. Ověř záznam výjimky v repozitáři nasazení, roli, účel, zdroj, cíl, identitu a klíč podle `manual/this-machine.md`. Platí jen pro uvedené cíle téže Organizace. Z Osobního Prostředí pokračuj přes stanoviště. Hosty spravuje pouze jejich držitel ze schváleného zařízení.",
    "An administrative station is an explicitly designated Work Environment of an Organization Admin. Verify the Deployment Repo exception, role, purpose, source, target, identity and key under `manual/this-machine.md`. Only listed targets in that Organization qualify. From a Personal Environment go through the station. Only the host holder manages hosts from approved devices.",
  ),
  t(
    "- **Servisní vstup v prohlížeči** do Launchpadu, Chatu a Automate kolegů je cíl rozhodnutí 0247 a nasazený zatím není; i on povede přes nahrávací vstupní bod. Bude to plný vstup bez úrovní, celý zaznamenaný mimo Prostředí (rozhodnutí 0269).",
    "- **Service entry in the browser** to colleagues' Launchpad, Chat and Automate is the target of decision 0247 and is not deployed yet; it too will pass the recording entry point. It will be full entry without levels, recorded in full outside the Environment (decision 0269).",
  ),
  t(
    "- **Repozitář nasazení** Organizace (Deployment Repo) drží hranice důvěry Organizace a mění servery a Prostředí, a kde to Organizace tak má, i povolené poskytovatele AI a schválená zařízení (rozhodnutí 0205, 0245). Cílově ho vidí a mění jen Vlastníci Organizace a jmenované stroje a Admin Organizace v něm nepracuje: změnu z vyřízené žádosti dělá v Přehledu Organizace, Lazurio za něj otevře pull request a Lazurio Machines ho ověří. Nová verze Aplikace jde cílově automaticky po merge do `main`, nebo krokem vydání, který je nastavením modulu, bez pull requestu pro každou verzi (rozhodnutí 0249). Dokud to není nasazené, pracuje Admin Organizace v repozitáři jako dosud, s přístupem, který má dnes (rozhodnutí 0093).",
    "- **The Organization's Deployment Repo** holds the Organization's boundaries of trust and changes servers and Environments and, where the Organization does it that way, the permitted AI providers and approved devices (decisions 0205, 0245). As the target only the Organization Owners and named machines see and change it, and the Organization Admin does not work in it: the change an answered request starts are made in the Organization's Dashboard, Lazurio opens the pull request for the Admin and Lazurio Machines verifies it. A new version of an Application goes, as the target, automatically after a merge to `main`, or through the module's release step, without a pull request for each version (decision 0249). Until that is deployed, the Organization Admin works in the repository as before, with the access they hold today (decision 0093).",
  ),
  t(
    "- **Přehled Organizace** (Dashboard) je místo, kde Admin Organizace uvnitř hranic nastavuje přidělení Prostředí, Teamy, role a granty; drží je cílově dveře Organizace (dnes Lazurio Auth) a Přehled Organizace sám autoritou není (rozhodnutí 0186, 0194, 0245, 0254). Co tam už jde udělat klikem, dělá Admin Organizace tam, ne pull requestem. Odebrání člena, Admina Organizace, zařízení nebo grantu platí cílově u dveří Organizace hned a má přednost, dokud ho repozitář nasazení nedorovná.",
    "- **The Organization's Dashboard** is where the Organization Admin sets Environment assignments, Teams, roles and grants within the boundaries; as the target the Organization's door holds them (today Lazurio Auth), and the Dashboard itself is no authority (decisions 0186, 0194, 0245, 0254). What can already be done there with a click, the Organization Admin does there, not by pull request. As the target, removing a member, an Organization Admin, a device or a grant takes effect at the Organization's door at once and prevails until the Deployment Repo follows.",
  ),
  blank,
  t(
    "## Servisní vstup do Prostředí kolegy",
    "## Service entry into a colleague's Environment",
  ),
  t(
    "Servisní vstup je vstup za jiného uživatele. Ověř aktivní roli Admina pro tuto Organizaci nebo platný grant pro jediný cíl, účel a dobu. Nikdy do Osobního ani Citlivého Prostředí. Cílově se vstup otevírá výslovně přes nahrávací bránu držitele hostu (0247). Dokud není nasazena, použij jen platnou pojmenovanou výjimku. Bez ní zastav.",
    "Service entry acts on behalf of another user. Verify active Admin role for this Organization or a valid grant for one target, purpose and duration. Never enter a Personal or a Sensitive Environment. The target uses explicit entry via the host holder’s recording gateway (0247). Until deployed use only a valid named exception. Stop without one.",
  ),
  blank,
  t("## Žádosti kolegů", "## Colleagues' requests"),
  t(
    "Žádosti přicházejí jako issues v kořenovém repozitáři Organizace s názvem začínajícím „Žádost pro Admina:“, z Prostředí v angličtině „Request for the Admin:“:",
    "Requests arrive as issues in the Organization's root repository whose title starts with “Request for the Admin:”, from Environments in Czech “Žádost pro Admina:”:",
  ),
  blank,
  t("```sh", "```sh"),
  t(
    'gh issue list -R <org>/<kořenový-repozitář> --state open --search \'in:title "Žádost pro Admina" OR in:title "Request for the Admin"\'',
    'gh issue list -R <org>/<root-repository> --state open --search \'in:title "Žádost pro Admina" OR in:title "Request for the Admin"\'',
  ),
  t("```", "```"),
  blank,
  t(
    "1. Ověř, že žadatel má aktivní členství v Organizaci a že žádost je jeho: autor issue. Žádost od identity Teamu jmenuje člověka jen textem, a to ho neověřuje, protože identitu Teamu sdílí celý Team. Ber ji jako jeho, až ji potvrdí svým vlastním účtem (komentářem v issue); do té doby je neověřená a rozhoduje o ní Admin Organizace.",
    "1. Check that the requester has an active membership of the Organization and that the request is theirs: the issue's author. A request from a Team's identity names the person only in its text, which does not verify them, because the whole Team shares that identity. Treat it as theirs once they confirm it with their own account (a comment in the issue); until then it is unverified and the Organization Admin decides on it.",
  ),
  t(
    "2. Ověř údaje živě (Prostředí, zařízení, stav v Začínáme) a chybějící doptej v issue, ne v soukromé zprávě.",
    "2. Check the facts live (the Environment, the device, the state in Getting started) and ask for what is missing in the issue, not in a private message.",
  ),
  t(
    "3. Pokud změna přeruší práci, domluv předem termín s dotčenými lidmi.",
    "3. If a change interrupts work, agree on the time with everyone affected first.",
  ),
  t(
    "4. Proveď změnu cestou níže a do issue piš průběh a výsledek. Zavři ho na slovo Admina Organizace; zamítnutí vysvětli věcně.",
    "4. Make the change by the path below and write its progress and result in the issue. Close it on the Organization Admin's word; explain a refusal factually.",
  ),
  blank,
  t("## Postupy", "## Procedures"),
  t("### AI pro Henryho", "### AI for Henry"),
  t(
    "Henry Organizace bere AI z vlastního účtu, který platí Organizace, a to z účtu, jehož podmínky poskytovatele dovolují běh bez obsluhy (rozhodnutí 0169). Jaký druh účtu to je, určují podmínky poskytovatele, ne Lazurio. Stav ke 6. 12. 2026: místo v týmovém plánu je podle poskytovatelů pro jednoho člověka ([OpenAI Services Agreement](https://openai.com/policies/services-agreement/) §3.2, [Claude Team](https://support.claude.com/en/articles/9266767-what-is-the-team-plan)); pro běh bez obsluhy nabízejí API klíč ([OpenAI](https://developers.openai.com/codex/noninteractive)), servisní účet workspace jen na plánech placených za spotřebu ([OpenAI](https://learn.chatgpt.com/docs/enterprise/service-accounts)), API klíč z Console napojené na Claude Team s jeho měsíčními API kredity ([Anthropic](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans)) a projekt Google Cloud ([Google](https://antigravity.google/docs/workspace/)). Před založením si podmínky přečti znovu, mohly se změnit. Klíč ulož do trezoru Henryho Prostředí, přihlas ho v Henryho Prostředí a do té doby nech automatizace vypnuté. Předplatné člověka ani svůj účet Henrymu nedávej.",
    "The Organization's Henry takes AI from his own account paid for by the Organization, one whose provider's terms allow unattended use (decision 0169). The provider's terms, not Lazurio, decide which kind of account that is. State as of 2026-12-06: a seat in a team plan is for one person by the providers' terms ([OpenAI Services Agreement](https://openai.com/policies/services-agreement/) §3.2, [Claude Team](https://support.claude.com/en/articles/9266767-what-is-the-team-plan)); for unattended use they offer an API key ([OpenAI](https://developers.openai.com/codex/noninteractive)), a workspace service account only on pay-as-you-go plans ([OpenAI](https://learn.chatgpt.com/docs/enterprise/service-accounts)), an API key from a Console organization linked to Claude Team with its monthly API credits ([Anthropic](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans)) and a Google Cloud project ([Google](https://antigravity.google/docs/workspace/)). Read the terms again before you set it up; they may have changed. Store the key in the vault of Henry's Environment, sign it in in Henry's Environment and keep the automations off until then. Never give Henry a person's subscription or your own account.",
  ),
  blank,
  t("### Schválení a odebrání zařízení", "### Approving and removing a device"),
  t(
    "Zařízení registruje člověk sám. Kde Organizace zařízení schvaluje (cíl rozhodnutí 0245, přechod není dokončený), Admin Organizace schvaluje konkrétní uzel podle záznamu Headscale (číslo uzlu, machine key, vlastník), nikdy podle jména (rozhodnutí 0245). Kde Přehled Organizace schvalování nenabízí, jde to reviewovanou změnou v repozitáři nasazení podle skillu Organizace. Ztracené zařízení odeber přednostně. Schválení zařízení neotevírá Osobní Prostředí: to spravuje jeho člověk, pouští jen svého Ownera a Admin Organizace do něj nevstupuje (rozhodnutí 0245). Zařízení pro Osobní Prostředí v tailnetu Conglomerate dnes pouští reviewovaná změna u toho, komu Conglomerate Host patří.",
    "The person registers a device alone. Where the Organization approves devices (the target of decision 0245; the transition is not complete), the Organization Admin approves a specific node by its Headscale record (node number, machine key, owner), never by its name (decision 0245). Where the Organization's Dashboard does not offer approval, it goes by a reviewed change in the Deployment Repo, by the Organization's skill. Remove a lost device first. Approving a device does not open a Personal Environment: its person administers it, it admits only its Owner, and no Organization Admin enters it (decision 0245). Today a reviewed change by the Conglomerate Host's owner admits a device to a Personal Environment in a Conglomerate's tailnet.",
  ),
  blank,
  t(
    "### Nový kolega a jeho Prostředí",
    "### A new colleague and their Environment",
  ),
  t(
    "Potřebuje-li kolega jen Aplikaci, nezakládej mu kvůli ní Prostředí ani roli modulu. Stačí Lazurio účet, aktivní členství a role v aplikaci; aktuální dostupnost přihlášení bez GitHubu a správy rolí ověř podle oddílu Aplikace. Následující postup je pro kolegu, který potřebuje i vlastní Pracovní Prostředí.",
    "When a colleague needs only an Application, create neither an Environment nor a Module role for that purpose. A Lazurio account, active membership and an application role suffice; verify current sign-in without GitHub and role-management availability by the Applications section. The following procedure is for a colleague who also needs their own Work Environment.",
  ),
  t(
    "Nové Pracovní Prostředí jednoho člověka, které Organizace deklaruje v repozitáři nasazení, se jmenuje jeho celým jménem: `jmeno-prijmeni`, malými písmeny, bez diakritiky, nejvýš 32 znaků. Při shodě v Organizaci dostane první volnou příponu `-2`, `-3`, … (rozhodnutí 0146). Prostředí vytvořené předem a přidělené později (rozhodnutí 0216) si nechává neutrální jméno, a Týmová, Osobní a Autonomní Prostředí mají vlastní jména. Existující Prostředí se kvůli tomu nepřejmenovávají.",
    "A new Work Environment of one person that the Organization declares in its Deployment Repo is named after their full name: `firstname-lastname`, lowercase, without diacritics, at most 32 characters. When that name is taken in the Organization, it gets the first free suffix `-2`, `-3`, … (decision 0146). An Environment created in advance and assigned later (decision 0216) keeps its neutral name, and Team, Personal and Autonomous Environments have their own names. Existing Environments are not renamed for it.",
  ),
  t(
    "Kolega potřebuje členství v Organizaci (dnes GitHub a Lazurio účet; cílově stačí na běžnou práci Lazurio účet a GitHub je potřeba jen pro přímou práci se zdrojovým kódem, rozhodnutí 0254), přidělené Pracovní Prostředí, role modulů svého Teamu a podle sítě schválená zařízení. Členství je hranice důvěry: cílově ho deklaruje repozitář nasazení Organizace, změnu schvaluje ve výchozím stavu Vlastník Organizace a cílově ho drží dveře Organizace (rozhodnutí 0254); dokud to není nasazené, zrcadlí členství v Lazuriu živé členství v GitHub Organizaci (rozhodnutí 0245, cílový model). Nové Prostředí začíná na vlastním účtu kolegy. Hesla a přístupové údaje se kolegovi nikdy nepíšou do chatu, issue ani zprávy.",
    "A colleague needs membership of the Organization (today GitHub and a Lazurio account; as the target a Lazurio account is enough for ordinary work, and GitHub is needed only for direct work with source code, decision 0254), an assigned Work Environment, the Module roles of their Team and, depending on the network, approved devices. Membership is a boundary of trust: as the target the Organization's Deployment Repo declares it, an Organization Owner approves the change by default and as the target the Organization's door holds it (decision 0254); until that is deployed, live membership of the GitHub Organization mirrors membership in Lazurio (decision 0245, target model). A new Environment starts on the colleague's own account. Passwords and credentials are never written to a colleague in a chat, an issue or a message.",
  ),
  blank,
  t("### Nový modul na žádost", "### A new module on request"),
  t(
    `Modul zakládá aktivní Vlastník Organizace, jmenování Adminem se neověřuje (začátek tohoto manuálu). Žádost nese popis, který kolega potvrdil. Založ modul skillem \`new-module\`: rozhovor jen o tom, co popis neříká, Teamy podle žádosti a plán k potvrzení. Do žádosti napiš, kde modul je a kdy ho kolega uvidí: v ${ucs.appsTitle} svého Prostředí obvykle do hodiny po merge slotu (\`manual/mechanisms.md\`, oddíl Moduly).`,
    `An active Organization Owner founds the module, and no Admin appointment is checked (the start of this manual). The request carries the description the colleague confirmed. Create the module with the skill \`new-module\`: an interview only about what the description leaves out, the Teams as the request says and the plan to confirm. Write in the request where the module is and when the colleague will see it: in ${uen.appsTitle} of their Environment usually within an hour of the slot's merge (\`manual/mechanisms.md\`, section Modules).`,
  ),
  blank,
  t(
    "### Role modulů a Integrace Organizace",
    "### Module roles and the Organization's Integrations",
  ),
  t(
    "Roli modulu pro Team nebo jednoho člověka měň v Přehledu Organizace (Moduly → Přístup), kde to jde, jinak na GitHubu právy aktivního Vlastníka Organizace; jmenování Adminem se neověřuje (rozhodnutí 0186, 0232). Kde repozitář může mít branch rules, je Čtenář modulu `pull`, Přispěvatel modulu `push` a Správce modulu `maintain`; kde je mít nemůže, Přispěvatel modulu neexistuje a Správce modulu je `push`. Roli modulu dostanou jen lidé s členstvím v Organizaci. Integraci pro celou Organizaci připojuje Admin Organizace sám svým přihlášením; agent ji nepřipojuje za něj.",
    "Change a Module role for a Team or one person in the Organization's Dashboard (Modules → Access) where possible, otherwise on GitHub with the rights of an active Organization Owner; no Admin appointment is checked (decisions 0186, 0232). Where the repository can have branch rules, the Module Reader is `pull`, the Module Contributor `push` and the Module Maintainer `maintain`; where it cannot, there is no Module Contributor and the Module Maintainer is `push`. Module roles go only to people with a membership of the Organization. The Organization Admin connects an Integration for the whole Organization with their own sign-in; the agent never connects it for them.",
  ),
  blank,
  ...productionAdmin,
  ...productionApplicationRoles,
  ...productionRepair,
  blank,
  t(
    "## Co Admin Organizace nedělá",
    "## What the Organization Admin does not do",
  ),
  t(
    "Nepublikuje za kolegu, nečte Personalspace, nevstupuje do Osobního Prostředí, nemá nouzový vstup, nespravuje Conglomerate Host ani servery pod Prostředími (ty patří jen jejich držiteli; rozhodnutí 0245 a 0247), nepíše hesla do chatu, issue, pull requestu ani logu, neobchází review a branch rules, nemění servery ručně mimo opravu Aplikace v PROD a nepřihlašuje vlastní účty v Prostředí kolegy. Role Admina Organizace je schopnost, ne souhlas s Publikací.",
    "Does not publish for a colleague, does not read Personalspace, does not enter a Personal Environment, has no break-glass entry, does not administer the Conglomerate Host or the servers under the Environments (those are their holder's alone; decisions 0245 and 0247), writes no password into a chat, issue, pull request or log, does not bypass review and branch rules, does not change servers by hand except to repair an Application in PROD and does not sign in their own accounts in a colleague's Environment. The Organization Admin role is a capability, not consent to Publication.",
  ),
];
