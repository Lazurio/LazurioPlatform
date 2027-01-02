import type { ShellEnvironmentKind } from "../shell/contract";
import { inKind } from "../shell/kind-name";
import { type MessageKey, messages } from "./messages";

// The words of Apps in the new Chat: an Application is what a person opens
// and its Repository is where it is changed (F76's addendum of 2026-12-29).
// The Launchpad's own pages say "module" for both and keep doing so; only a
// text that says it is here anew, under the key both ask for. Commands, files
// and identifiers keep their names.

const en = {
  appsAll: "Back to Apps",
  appsAbout: "About the app",
  appsInfoModule: "About the app",
  appsModuleAccess: "Access to the app's repository",
  appsDevelopmentHint: "The app as it runs in {this}",
  appsDescriptionApp: "Working files and materials.",
  appsDescriptionDefault: "An application for day-to-day work.",
  appsSayNoApp: "{name} has nothing to open yet.",
  appsSayCannotStart: "{name} cannot start right now.",
  appsGuestHint:
    "An app of another Organization, read here only. Changes belong to its home Organization, and GitHub decides who can read it.",
  appsGuestApp: "Not started here. Open it in its home Organization.",
  appsGuestRevoked:
    "GitHub no longer lets {this} read it. The copy here stays but is not kept up to date; ask an Organization Admin of {home} for access.",
  catalogNoModules:
    "You have no apps here yet. Ask an Organization Admin for access.",
  catalogReasonNotExecutable:
    "The state of this Organization's settings does not allow its apps to run.",
  catalogReasonDeclaration:
    "The app's declaration in modules.manifest.json conflicts with another.",
  catalogReasonModuleUnavailable:
    "The app's repository or its lazurio.module.json cannot be read here.",
  catalogReasonNoApp: "The repository has no app to run.",
  catalogReasonDeclarationNotRegular:
    "{file} is not a regular file (a symlink, for example); Lazurio reads an app's files only as files of your own copy of its repository.",
  preparationReasonLockfileUnused:
    "{file} lies beside a package that declares nothing to install: such a package needs no lockfile and Bun keeps none for it, so this one is left over. Remove it from the app's repository, or declare the dependencies it locks.",
  preparationReasonPackageManager:
    "The packageManager of {file} is not an exact Bun version (bun@x.y.z); Lazurio installs and runs apps with Bun.",
  preparationReasonApplicationsOverlap:
    "{file} lies inside, or contains, the directory of another app of this repository, whose running app its install could change, so a start does not install it. Keep the apps in sibling directories (app/v1, app/v2); an app that declares its preparation (lazurio.preparation) can be prepared explicitly (lazurio module prepare) while the others are stopped.",
  preparationReasonScriptFailed:
    "The preparation script declared in {file} failed after the dependencies were installed, so the app was not started. Fix the preparation and start again.",
  moduleReasonToolchain:
    "Bun is missing from ~/.local/bin, where Lazurio runs apps with it. Ask an agent to install it.",
  moduleReasonPortOccupied:
    "Another process listens on the app's declared port. Stop it first.",
  modulePrerequisitesNotReady:
    "The app's declared check still fails after its dependencies were installed and its preparation ran, so it was not started. Fix the preparation or the check and start again.",
  moduleReasonRequiredSlotMissing:
    "The app requires {file}, which is not in {this} beside it, so it was not started. Synchronize the Organization, or ask for access to that repository, and start again.",
  moduleReasonDataMountForeign:
    "The app was not started: its data ({file}) are declared in a repository that is not your own private one, so Lazurio did not download them. Ask an agent in Chat to point the app at your own private data repository.",
  appPreparationRecoveryRequired:
    "An earlier dependency preparation of this app did not finish or its cleanup is unconfirmed. Preparing and starting stay blocked until that is explicitly recovered; stopping and status are unaffected.",
  appDeclarationChanged:
    "The app's declaration or its location changed. Load the page again and check that it is the app you mean.",
  moduleNoLinkEntry:
    "No link: the recorded entry of {this} names no address for apps yet.",
  moduleNoLinkApp:
    "No link: the gateway of {this} serves only the repository's default app.",
  moduleReasonCheckoutChanging:
    "The app's files changed during every build; try again once they are still.",
  moduleSyncBlockedChanges:
    "The app doesn't update by itself because its main version has unfinished changes.",
  moduleSyncBlockedBranch:
    "The app doesn't update by itself because its main version is on another branch.",
  moduleKeepsRunning:
    "Keeps running when Lazurio restarts; ends with a reboot.",
  moduleSessionBound: "Ends when Lazurio ends.",
  newModuleByAdmin:
    "The Organization Admin creates new apps and decides who gets access. You send them a description.",
  newModulePrivate:
    "An agent builds the app with you and shows you a plan first. At first only you and the Organization Owners have it. If colleagues should have it from the start, tell the agent and it prepares a request.",
  marketWhat:
    "In Chat, the agent prepares a private app {title} for {name} with you. Before anything there changes, it shows you the plan to approve.",
  marketWhatPersonal:
    "In Chat, the agent prepares a private app {title} in your personal space with you, as repositories of your GitHub account. Before anything changes, it shows you the plan to approve.",
  marketTaken:
    "{name} already has an app named {module}. If it comes from this template, or the template came from it, the release goes into it; otherwise the agent agrees another name with you.",
  marketTakenPersonal:
    "Your personal space already has an app named {module}. If it comes from this template, the release goes into it; otherwise the agent agrees another name with you.",
} as const satisfies Partial<Record<MessageKey, string>>;

const cs: Readonly<Record<keyof typeof en, string>> = {
  appsAll: "Zpět do Aplikací",
  appsAbout: "O aplikaci",
  appsInfoModule: "O aplikaci",
  appsModuleAccess: "Přístup k Repozitáři Aplikace",
  appsDevelopmentHint: "Aplikace, jak běží v {tomto}",
  appsDescriptionApp: "Pracovní podklady a soubory.",
  appsDescriptionDefault: "Aplikace pro každodenní práci.",
  appsSayNoApp: "{name} zatím nemá co otevřít.",
  appsSayCannotStart: "{name} teď nejde spustit.",
  appsGuestHint:
    "Aplikace jiné Organizace, tady jen ke čtení. Změny patří do její domovské Organizace a přístup k ní určuje GitHub.",
  appsGuestApp: "Tady se nespouští. Otevřete ji v její domovské Organizaci.",
  appsGuestRevoked:
    "GitHub už {tomuto} čtení nedovoluje. Kopie tu zůstává, ale neaktualizuje se; o přístup požádejte Admina Organizace {home}.",
  catalogNoModules:
    "Zatím tu nemáte žádné aplikace. O přístup požádejte Admina Organizace.",
  catalogReasonNotExecutable:
    "Stav nastavení této Organizace nedovoluje spouštět její aplikace.",
  catalogReasonDeclaration:
    "Deklarace aplikace v modules.manifest.json je v konfliktu s jinou.",
  catalogReasonModuleUnavailable:
    "Repozitář Aplikace nebo jeho lazurio.module.json tu nelze přečíst.",
  catalogReasonNoApp: "Repozitář nemá žádnou aplikaci ke spuštění.",
  catalogReasonDeclarationNotRegular:
    "{file} není obyčejný soubor (například je to symlink); Lazurio čte soubory aplikace jen jako soubory vaší vlastní kopie jejího repozitáře.",
  preparationReasonLockfileUnused:
    "{file} leží vedle balíčku, který nedeklaruje nic k instalaci: takový balíček lockfile nepotřebuje a Bun pro něj žádný nedrží, takže tento tu zůstal navíc. Odstraňte ho z Repozitáře Aplikace, nebo deklarujte závislosti, které zamyká.",
  preparationReasonPackageManager:
    "packageManager v {file} není přesná verze Bunu (bun@x.y.z); Lazurio aplikace instaluje a spouští Bunem.",
  preparationReasonApplicationsOverlap:
    "{file} leží ve složce jiné aplikace tohoto repozitáře, nebo ji obsahuje, a jeho instalace by mohla změnit soubory, které ta běžící aplikace používá, proto ho start neinstaluje. Mějte aplikace v sourozeneckých složkách (app/v1, app/v2); aplikaci s deklarovanou přípravou (lazurio.preparation) lze připravit výslovně (lazurio module prepare), když ostatní neběží.",
  preparationReasonScriptFailed:
    "Přípravný skript deklarovaný v {file} po instalaci závislostí selhal, proto aplikace nebyla spuštěna. Opravte přípravu a spusťte ji znovu.",
  moduleReasonToolchain:
    "V ~/.local/bin chybí Bun, se kterým Lazurio aplikace spouští. Požádejte agenta, ať ho nainstaluje.",
  moduleReasonPortOccupied:
    "Na deklarovaném portu aplikace poslouchá jiný proces. Nejdřív ho zastavte.",
  modulePrerequisitesNotReady:
    "Deklarovaná kontrola aplikace neprošla ani po instalaci závislostí a její přípravě, proto nebyla spuštěna. Opravte přípravu nebo kontrolu a spusťte ji znovu.",
  moduleReasonRequiredSlotMissing:
    "Aplikace potřebuje {file}, který v {tomto} vedle ní není, proto nebyla spuštěna. Synchronizujte Organizaci nebo si požádejte o přístup k tomu repozitáři a spusťte ji znovu.",
  moduleReasonDataMountForeign:
    "Aplikace nebyla spuštěna: její data ({file}) jsou uvedená v repozitáři, který není váš vlastní soukromý, proto je Lazurio nestáhlo. Požádejte agenta v Chatu, ať aplikaci nasměruje na váš vlastní soukromý repozitář dat.",
  appPreparationRecoveryRequired:
    "Dřívější příprava závislostí této aplikace nedoběhla nebo není potvrzen její úklid. Příprava i spuštění zůstávají zablokované, dokud se to výslovně nevyřeší; zastavení a stav fungují dál.",
  appDeclarationChanged:
    "Změnila se deklarace aplikace nebo její umístění. Načtěte stránku znovu a ověřte, že jde o aplikaci, kterou myslíte.",
  moduleNoLinkEntry:
    "Bez odkazu: zaznamenaný vstup {tohoto} zatím neuvádí adresu pro aplikace.",
  moduleNoLinkApp:
    "Bez odkazu: vstup {tohoto} obsluhuje jen výchozí aplikaci repozitáře.",
  moduleReasonCheckoutChanging:
    "Soubory aplikace se měnily během každého sestavení; zkuste to znovu, až se ustálí.",
  moduleSyncBlockedChanges:
    "Aplikace se sama neaktualizuje, protože její hlavní verze má rozpracované změny.",
  moduleSyncBlockedBranch:
    "Aplikace se sama neaktualizuje, protože její hlavní verze je na jiné větvi.",
  moduleKeepsRunning:
    "Běží dál i po restartu Lazuria; restart Prostředí ji ukončí.",
  moduleSessionBound: "Skončí spolu s Lazuriem.",
  newModuleByAdmin:
    "Novou aplikaci zakládá Admin Organizace: založí ji a určí, kdo k ní bude mít přístup. Vy mu pošlete popis.",
  newModulePrivate:
    "Aplikaci s vámi postaví agent a nejdřív vám ukáže plán. Zatím ji budete mít jen vy a Vlastníci Organizace. Mají-li ji mít od začátku i kolegové, řekněte to agentovi a připraví žádost.",
  marketWhat:
    "Agent s vámi v Chatu připraví soukromou aplikaci {title} pro Organizaci {name}. Než se v ní cokoli změní, ukáže vám plán ke schválení.",
  marketWhatPersonal:
    "Agent s vámi v Chatu připraví soukromou aplikaci {title} ve vašem osobním prostoru, jako repozitáře vašeho účtu na GitHubu. Než se cokoli změní, ukáže vám plán ke schválení.",
  marketTaken:
    "Organizace {name} už aplikaci {module} má. Pokud vychází z této šablony nebo šablona vznikla z ní, vydání se převezme do ní; jinak s vámi agent domluví jiný název.",
  marketTakenPersonal:
    "Váš osobní prostor už aplikaci {module} má. Pochází-li z této šablony, vydání půjde do ní; jinak s vámi agent domluví jiný název.",
};

const filled = new Map<string, ReturnType<typeof messages>>();

/** The Launchpad's catalog in the words of Apps, for the Environment's kind
 * (`messages`). */
export function appMessages(
  locale: unknown,
  kind: ShellEnvironmentKind | null = null,
): ReturnType<typeof messages> {
  const own = locale === "cs" ? cs : en;
  const key = `${own === cs}:${kind}`;
  const known = filled.get(key);
  if (known !== undefined) return known;
  const words = Object.freeze({
    ...messages(locale, kind),
    ...Object.fromEntries(
      Object.entries(own).map(([name, text]) => [name, inKind(text, kind)]),
    ),
  });
  filled.set(key, words);
  return words;
}
