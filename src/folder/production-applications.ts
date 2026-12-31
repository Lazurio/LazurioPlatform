import type { Text } from "./render";

const t = (cs: string, en: string): Text => ({ cs, en });
const same = (text: string): Text => t(text, text);
const blank = t("", "");

// Applications (decision 0249) and sharing from a person's Environment are separate
// delivery paths. These instructions describe the production path; availability
// must be checked against the Organization's deployed lane, never inferred from
// the presence of this manual.
export const productionRequestRule: Text = t(
  "- Pro zveřejnění Aplikace nebo její nové verze ověř živě roli: Admin Organizace postupuje podle `manual/admin.md`; bez této role nic nenasazuj ani nepublikuj, připrav jednu žádost Adminovi Organizace v kořenovém repozitáři Organizace a jednou větou řekni, kdo a kde ji schválí. Stejně postupuj, když Aplikace v PROD nejede.",
  "- For publishing an Application or a new version of it, check the role live: the Organization Admin follows `manual/admin.md`; without that role deploy and publish nothing, prepare one request to the Organization Admin in the Organization's root repository and say in one sentence who approves it and where. Do the same when an Application in PROD does not work.",
);

// Shared by new-module and module-standard: one production-readiness checklist
// for a new or an existing module, in addition to the ordinary Module Standard.
export const productionRequirements: readonly Text[] = [
  blank,
  t("### Aplikace", "### Applications"),
  t(
    "Lidem se říkají jen dva pojmy: Modul a Aplikace (rozhodnutí 0249, zatím nenasazené). Aplikace je vydaná verze modulu na `<modul>.<org>.lazurio.app`, kterou lidé otevírají účtem Lazurio bez Prostředí; sestavená verze z `main` v Prostředí je její STAGING a worktree modulu na localhostu prohlížeče Prostředí její DEV, obojí pro stavitele a agenty. Každý modul s aplikací se má stát Aplikací, jakmile projde kontrolou `lazurio module readiness` (`docs/module-readiness.md`). Dostupnost Aplikace ověř v repozitáři nasazení a v důkazech rolloutu; samotný manuál ani běh STAGING nejsou důkaz nasazení. Dokud Organizace tuto cestu nemá, popiš blokaci a připrav žádost, neslibuj hotovou adresu.",
    "People are told about two things only, a Module and an Application (decision 0249, not yet deployed). An Application is a Module's released version at `<module>.<org>.lazurio.app`, which people open with their Lazurio account without an Environment; the built version from `main` in an Environment is its STAGING and the module's worktree on a loopback port in the Environment browser its DEV, both for builders and agents. Every module with an app is to become an Application once it passes `lazurio module readiness` (`docs/module-readiness.md`). Check an Application's availability in the Deployment Repo and rollout evidence; neither this manual nor a running STAGING proves deployment. Until the Organization has this path, describe the blocker and prepare the request, never promise a working address.",
  ),
  t(
    "- **Vydání a běh.** Nasazuje se sestavená verze přesného commitu se zelenou CI, nikdy vývojový server ani pohyblivá větev. Dnešní cesta přes pull request nasazení a krok vydání, když je u modulu zapnutý, nesou tag vydání; při automatickém nasazení po merge do `main` (rozhodnutí 0249, zatím nenasazené) je důkazem přesný commit na `main` se zelenými kontrolami a tag není potřeba. Host a port ber jen z `LAZURIO_RUNTIME_LISTENER_<ID>_HOST` a `_PORT`, veřejnou adresu z `_EXTERNAL_ORIGIN`. Health vrací přímo 200, dokud nejsou otevřená data 503, a server běží jako jeden proces. Aplikace je úsporná: CI modulu hlídá paměťový strop sestavené aplikace s reprezentativními daty pod dávkou požadavků a aplikace, která se pod něj nevejde, neprojde, dokud ji agenti nezeštíhlí; hodnotu stropu určí měření (Module Standard, Memory; rozhodnutí 0249, dodatek 2026-11-22).",
    "- **Release and runtime.** Deploy the built version of an exact commit with green CI, never a development server or a moving branch. Today's path through a deployment pull request, and a release step where a module has it on, carry a release tag; with automatic deployment after a merge to `main` (decision 0249, not yet deployed) the evidence is the exact commit on `main` with green checks, and no tag is needed. Take host and port only from `LAZURIO_RUNTIME_LISTENER_<ID>_HOST` and `_PORT`, the public origin from `_EXTERNAL_ORIGIN`. Health returns 200 directly, 503 until the data are open, and the server runs as one process. An Application is frugal: the module's CI enforces a memory ceiling on the built app started with representative data under a burst of requests, and an app that does not fit under it does not pass until agents make it leaner; measurement sets the ceiling's value (Module Standard, Memory; decision 0249, addendum of 2026-11-22).",
  ),
  t(
    "- **Role v aplikaci.** Identitu a roli čti jen přes `appAccess` z `@lazurio/module-kit` a ověřuj je na serveru u každého požadavku. `entry: unknown`, chybějící role a nepřihlášený vstup nedávají žádné právo. Co smí Uživatel aplikace a Admin aplikace, určuje modul; vlastní přihlášení ani důvěru v klientské hlavičky nestav (rozhodnutí 0231, 0234). Jak role vznikla, i z role modulu (0249), řeší Lazurio Auth; aplikace zná jen roli v aplikaci. Role aplikace nedává zdrojový kód ani vstup do Prostředí.",
    "- **Application roles.** Read identity and role only through `appAccess` of `@lazurio/module-kit` and enforce them on the server on every request. `entry: unknown`, a missing role and unauthenticated entry grant no right. The module defines what an Application User and Application Admin may do; build no sign-in or trust in client headers of your own (decisions 0231, 0234). How the role came about, from a Module role too (0249), is Lazurio Auth's; the app knows only the application role. An application role grants neither source code nor entry to an Environment.",
  ),
  t(
    "- **Jediný zapisovatel dat.** Aplikace je jediným zapisovatelem svých produkčních dat; u repository-db je její hostitel jediným synchronizačním místem pro `<modul>-data`. Na hostiteli dostane aplikace vždy `LAZURIO_RUNTIME_DATA_WRITER`: při `true` zapisuje, při `false` a každé jiné hodnotě nezapisuje, nestahuje ani nepublikuje; runtime s `LAZURIO_RUNTIME_DEPLOYMENT=production` bez `true` nezapisuje nikdy. Produkční data zapisuje jen Aplikace (PROD): lidé v jejím rozhraní, agenti přes její MCP (rozhodnutí 0249, dodatek 2026-11-22). STAGING ve V3 zapisuje do skutečných dat, dokud zápis nepřevezme Aplikace; po předání pracuje na vlastní větvi dat svého Prostředí `env/<Prostředí>` v místní kopii datového repozitáře, kterou vytvoří výslovný krok, nikdy sama při prvním otevření STAGING; do produkce z ní vede jen ruční změna přes Aplikaci na výslovný pokyn, nikdy hromadný přenos (rozhodnutí 0249, dodatek 2026-12-06). Odkud bere data DEV ve V3, rozhodnuté není. Ve V4 pracují jen nad syntetickou databází modulu, nikdy nad kopií nebo větví produkce; produkční databáze patří jen Aplikaci (dodatek 2026-12-09). Ve V3 zapisuje modul v Prostředí do skutečných dat jako dnes, dokud Správce modulu zápis do Aplikace nepřepne, i když Aplikace běží na zkoušku s `data.writer: false`; ve V4 Prostředí do ostrých dat nezapisuje nikdy. Zápis do Aplikace přepne Správce modulu, nebo Admin Organizace, jedním vědomým krokem se zálohou dat, až kontrola připravenosti řekne, že je modul připravený; starou cestu neodpojuj dřív, než nová prokazatelně běží. Před přesunem zapisovatele zaznamenej dosavadního a nového zapisovatele, souhlas a postup; do té doby běží Aplikace jen ke zkoušce s `data.writer: false` a nesmí vzniknout druhý zapisovatel.",
    "- **One data writer.** The Application is the only writer of its production data; for repository-db its host is the sole sync host of `<module>-data`. On the host the app always gets `LAZURIO_RUNTIME_DATA_WRITER`: with `true` it writes; with `false` or any other value it neither writes, pulls nor publishes; a runtime stating `LAZURIO_RUNTIME_DEPLOYMENT=production` never writes without `true`. Only the Application (PROD) writes production data: people in its interface, agents through its MCP (decision 0249, addendum of 2026-11-22). In V3, STAGING writes the real data until the Application takes over the writing; after the hand-over it works on its Environment's own branch of the data, `env/<Environment>` in a local copy of the data repository, made by an explicit step, never by itself when STAGING is first opened; to production leads only a manual change through the Application on an explicit word, never a bulk transfer (decision 0249, addendum of 2026-12-06). Where DEV's data come from in V3 is not decided. In V4 they work only over the Module's synthetic database, never over a copy or a branch of production; the production database belongs to the Application alone (addendum of 2026-12-09). In V3, until the Module Maintainer switches its writing over to the Application, the module writes the real data in the Environment as today; in V4 an Environment never writes production data. The Module Maintainer, or the Organization Admin, switches the writing to the Application in one deliberate step with a backup of the data, once the readiness check says the module is ready; never switch off the old path before the new one demonstrably runs. Before moving the writer record the current and new writer, consent and the steps; until then the Application runs as a trial with `data.writer: false`, and never create a second writer.",
  ),
  t(
    "- **Tajemství a MCP.** Deklaruj jen názvy potřebných tajných hodnot a jejich účel; hodnoty dodá trezor Organizace řízenou cestou Machines, nikdy Git, issue ani log. Volitelné `/mcp` je MCP server aplikace podle oddílu Tools for agents v `docs/module-standard.md`: za bránou s Bearer access tokenem Lazurio Auth získaným přes Lazurio login (audience hostitele, scope `<klient hostitele>-mcp`, role pro konkrétní aplikaci), identita jen přes `appAccess`. Brána ověřuje token i roli; nepřihlášené volání vrátí 401 s odkazem na metadata chráněného prostředku a se scope. Ověř i odmítnutí neplatného tokenu, nesprávné audience a chybějící role; veřejný nebo pevný sdílený token není přístupová cesta.",
    "- **Secrets and MCP.** Declare only the names and purposes of required secrets; the Organization's vault supplies values through Machines custody, never Git, an issue or a log. Optional `/mcp` is the app's MCP server as the section Tools for agents of `docs/module-standard.md` describes: behind the gateway with a Lazurio Auth Bearer access token obtained through Lazurio sign-in (the host's audience, scope `<host client>-mcp`, a role for the specific application), identity only through `appAccess`. The gateway validates the token and role; unauthenticated calls return 401 with a link to protected-resource metadata and the scope. Check rejection of invalid tokens, wrong audiences and missing roles too; public access or a fixed shared token is no access path.",
  ),
  t(
    "Dnes zveřejnění, novou nasazovanou verzi a změnu zapisovatele schvaluje Admin Organizace podle `manual/admin.md`. Cílově (0249, zatím nenasazené) jde nová verze k lidem sama po merge do `main`, se zelenými kontrolami a zálohou dat, a když nová verze nenastartuje, běží dál ta dosavadní; kde je u modulu zapnutý krok vydání, vydává Správce modulu, nebo koho Vlastník určí; kdo krok zapíná a čím se to hlídá, je otevřené (podle Matěje Vlastníci Organizace). Bez role Admina Organizace připrav jednu žádost Adminovi Organizace; vydání modulu Správcem modulu dnes samo nasazení neschvaluje.",
    "Today the Organization Admin approves publication, each newly deployed version and a writer change by `manual/admin.md`. As the target (0249, not yet deployed) a new version reaches people by itself after a merge to `main`, with passing checks and a backup of the data, and when the new version does not start, the running one stays; where a module has the release step on, the Module Maintainer releases, or whom an Owner names; who switches the step on and how that is enforced is open (Matěj: the Organization's Owners). Without the Organization Admin role prepare one request; today a Module Maintainer's module release alone does not approve deployment.",
  ),
];

export const productionMechanisms: readonly Text[] = [
  blank,
  t("## Aplikace", "## Applications"),
  t(
    "Aplikace je vydaná a sestavená aplikace modulu, kterou Organizace provozuje na svém serveru pro lidi, kteří potřebují jen aplikaci (rozhodnutí 0239 a 0249, zatím nenasazené); sestavená verze z `main` v Prostředí je její STAGING a worktree modulu na localhostu prohlížeče Prostředí její DEV, obojí pro stavitele a agenty. Vstupují svým Lazurio účtem a rolí Uživatel aplikace nebo Admin aplikace: nepotřebují Prostředí, tailnet, GitHub ani zdrojový kód. Musí mít aktivní členství v téže Organizaci. Adresa má tvar `<modul>.<org>.lazurio.app`, kde `org` je runtime slug Organizace (GitHub login malými písmeny); skutečný odkaz ber z nasazení a ověř ho, nikdy ho neskládej jen podle tohoto tvaru.",
    "An Application is a released, built module app that its Organization runs on its own server for people who need only the app (decisions 0239 and 0249, not yet deployed); the built version from `main` in an Environment is its STAGING and the module's worktree on a loopback port in the Environment browser its DEV, both for builders and agents. They enter with their Lazurio account and an Application User or Application Admin role: they need no Environment, tailnet, GitHub or source code. They must hold active membership of the same Organization. The address has the form `<module>.<org>.lazurio.app`, where `org` is the Organization's runtime slug (lower-case GitHub login); take the actual link from the deployment and verify it, never construct it from the pattern alone.",
  ),
  t(
    "Ověř skutečné nasazení a nezávisle role v Aplikaci i v modulu. Přístup k Aplikaci nedává právo ke zdrojům, datovému repozitáři ani do Prostředí. Používej povolené nástroje Aplikace. Nasazení na Hostiteli aplikací a jeho ověření patří Adminovi podle `manual/admin.md`. Automatické vydávání každého modulu je cíl (0249).",
    "Verify deployment and check Application and Module roles independently. Application access grants no source, data repository or Environment access. Use authorized Application tools. The Admin handles deployment on the Application host and verification under `manual/admin.md`. Automatic release of every module is a target (0249).",
  ),
  t(
    "Toto je cesta Aplikace (B). Sdílení STAGING z něčího Pracovního Prostředí je samostatná cesta A a končí, jakmile má modul svou Aplikaci; STAGING, DEV ani sdílení Prostředí nejsou zveřejněním Aplikace. Nezaměňuj rozhodnutý návrh s nasazenou službou: nejdřív zkontroluj aktuální pipeline Organizace, bránu a její důkazy. Člověk se pak sám přihlásí k ověřené adrese; nasazení, role a změny hostitele zařizuje Admin Organizace.",
    "This is the Application path (B). Sharing STAGING from someone's Work Environment is the separate path A and ends once the module has its Application; STAGING, DEV or sharing an Environment does not publish an Application. Never confuse the decided design with a deployed service: first check the Organization's current pipeline, gateway and evidence. The person then signs in at the verified address themselves; the Organization Admin arranges deployment, roles and host changes.",
  ),
  t(
    "Když Aplikace v PROD nejede, opravu má na starosti Admin Organizace: na server s Aplikacemi má plný vstup a postup je v `manual/admin.md`, oddíl Oprava Aplikace v PROD. Uživatel aplikace mu to nahlásí žádostí. Správce modulu opraví chybu v kódu Aplikace a vydá novou verzi. Vadu, kterou dodává Lazurio, předá Admin Organizace jako issue.",
    "When an Application in PROD does not work, the repair is the Organization Admin's: they have full entry to the application host, and the procedure is in `manual/admin.md`, section Repairing an Application in PROD. An Application User reports it to them with a request. The Module Maintainer repairs a fault in the Application's code and releases a new version. The Organization Admin hands a defect in what Lazurio delivers over as an issue.",
  ),
];

export const productionAdmin: readonly Text[] = [
  blank,
  t("### Aplikace", "### Applications"),
  t(
    "Jako agent Admina Organizace tuto žádost vyřiď sám v jeho živých právech a publikačním mandátu. Neeskaluj operátorovi Lazuria schválení aplikace, její verze nebo rolí, které patří Adminovi Organizace. Skutečné chybějící oprávnění či vadu mechanismu popiš přesnému vlastníkovi; neobcházej ji ručním zásahem na hostiteli a neoznačuj žádost za vyřízenou. Aplikaci, která nejede, opravuj podle oddílu Oprava Aplikace v PROD.",
    "As the Organization Admin's agent, handle this request yourself within their live rights and Publication mandate. Do not escalate to a Lazurio operator approval of an app, its version or roles that belong to the Organization Admin. Report a genuinely missing right or a mechanism defect to its exact owner; do not work around it by editing the host by hand or call the request complete. Repair an Application that does not work by the section Repairing an Application in PROD.",
  ),
  t(
    "1. **Ověř roli a žádost.** Použij živé ověření role výše, načti pravidla Organizace a repozitáře nasazení a ověř členství žadatele i příjemců rolí v Lazurio Auth. Zkontroluj, že kořenový repozitář přijímá Issues (`gh api repos/<org>/<kořenový-repozitář> --jq .has_issues`). Má-li je vypnuté, doporuč Adminovi Organizace jejich zapnutí v Settings → General → Features → Issues; s jeho mandátem a živým právem správy je zapni a zpětně ověř. Žádost nepřesouvej do infra repozitáře ani ji nepřiřazuj operátorovi Lazuria.",
    "1. **Check the role and request.** Use the live role check above, load the Organization's and Deployment Repo's rules and verify the requester and role recipients' membership in Lazurio Auth. Check that the root repository accepts Issues (`gh api repos/<org>/<root-repository> --jq .has_issues`). If disabled, recommend that the Organization Admin enable them in Settings → General → Features → Issues; with their mandate and live administration right enable them and read back the setting. Never move the request to an infra repository or assign it to a Lazurio operator.",
  ),
  t(
    "2. **Zkontroluj připravenost.** Žádost musí uvádět modul a repozitář, tag vydání a přesný commit, zelenou CI na tomto commitu, úspěšné sestavení a health, serverové `appAccess` a chování obou rolí, příjemce rolí podle Lazurio účtu (v žádosti Lazurio username, případně propojený GitHub login; skutečnou osobu ověří Přehled Organizace), jediného zapisovatele a plán případného přepnutí, názvy potřebných tajemství a jejich dostupnost z trezoru. U MCP ověř token, audience a roli pro danou aplikaci a odmítnutí bez nich. Hodnoty tajemství ani tokeny do žádosti nekopíruj.",
    "2. **Check readiness.** The request must name the module and repository, release tag and exact commit, green CI on that commit, a successful build and health, server-side `appAccess` and both roles' behavior, role recipients by Lazurio account (the request's Lazurio username or linked GitHub login; the Organization's Dashboard verifies the actual person), the sole writer and any cutover plan, the required secret names and their availability from the vault. For MCP check the token, audience and role for that app and rejection without them. Copy no secret values or tokens into the request.",
  ),
  t(
    "3. **Připrav a schval nasazení.** Toto je dnešní cesta: cílově jde nová verze sama po merge do `main` podle manifestu modulů, nebo krokem vydání u modulu, v němž vydává Správce modulu, bez pull requestu pro každou verzi, a Admin Organizace smí Aplikaci zastavit (rozhodnutí 0249); dokud to není nasazené, pracuje Admin Organizace v repozitáři nasazení jako dosud. Ve vlastním worktree repozitáře nasazení připrav pull request do deklarace `applications` příslušného Hostitele aplikací: `module`, `slug`, `tag`, přesný `commit` a `data.repository`, `data.branch`, `data.writer` podle kontraktu pipeline. Jeden modul má právě jednoho hostitele. Přilož odkaz na původní žádost; pro každou novou verzi vznikne nový reviewovaný návrh. Vyžádej nezávislé review na přesném headu, zelenou CI a Plán a dodrž branch rules. Merge Admina Organizace je schválením vydané verze; apply čeká i na Permit a další požadované schválení pipeline. Spouští ho runner, nikdy ruční instalace.",
    "3. **Prepare and approve deployment.** This is today's path: as the target a new version goes by itself after a merge to `main` from the module manifest, or through the module's release step, in which the Module Maintainer releases, without a pull request for each version, and the Organization Admin may stop an Application (decision 0249); until that is deployed, the Organization Admin works in the Deployment Repo as before. In your own Deployment Repo worktree prepare a pull request to the chosen Application host's `applications` declaration: `module`, `slug`, `tag`, exact `commit` and `data.repository`, `data.branch`, `data.writer` by the pipeline contract. One module has exactly one host. Link the original request; every new version gets a new reviewed proposal. Obtain independent exact-head review, green CI and the Plan and follow branch rules. The Organization Admin's merge approves the released version; apply also waits for the Permit and any further pipeline approval. A runner performs it, never a manual installation.",
  ),
  t(
    "4. **Přiděl nebo odeber roli v aplikaci.** Řiď se oddílem Role v Aplikaci níže. Admin aplikace není Admin Organizace a role aplikace nedává roli modulu ani celé Prostředí. Přidání, odebrání a přepnutí zapisovatele jsou přesné operace v mandátu Admina Organizace, nikoli vedlejší účinek nasazení.",
    "4. **Assign or remove an application role.** Follow the section Roles in an Application below. An Application Admin is not an Organization Admin and an application role grants neither a Module role nor the whole Environment. Adding, removing and switching the writer are exact operations within the Organization Admin's mandate, never a deployment side effect.",
  ),
  t(
    "5. **Ověř jako Uživatel aplikace.** Z nezávislé relace přes veřejnou bránu ověř Lazurio login, povolené čtení a změny podle role, odmítnutí cizí aplikace a vstupu do Prostředí, odmítnutí bez role a po odebrání role. Pokud je nasazení jen pro čtení, zkus i odmítnutí zápisu. U MCP ověř přihlášené volání i 401 bez tokenu a odmítnutí nesprávné audience a role. Zkontroluj health a readback vydání, commitu i jediného zapisovatele.",
    "5. **Verify as an Application User.** From an independent session through the public gateway check Lazurio sign-in, allowed reads and changes by role, denial of another app and Environment entry, denial without a role and after its removal. For a read-only deployment, check write rejection too. For MCP check an authenticated call as well as 401 without a token and rejection of a wrong audience or role. Check health and the readback of the release, commit and sole writer.",
  ),
  t(
    "6. **Zapiš výsledek do původní žádosti.** Uveď odkaz na pull request nasazení, schválený head a vydání, skutečnou adresu z readbacku, udělené nebo odebrané role a komu, zapisovatele, stav health a provedená ověření. Nezaměňuj připraveno, schváleno, nasazeno a ověřeno. Co blokuje dokončení, pojmenuj a žádost nech otevřenou; uzavři ji jen na pokyn Admina Organizace.",
    "6. **Record the result in the original request.** Give the Deployment Repo pull request, approved head and release, actual address from readback, roles assigned or removed and for whom, writer, health and checks performed. Distinguish prepared, approved, deployed and verified. Name anything that blocks completion and leave the request open; close it only on the Organization Admin's instruction.",
  ),
];

// The Organization Admin's entry to the application host (decision 0239,
// amendment of 2026-12-27) and what an agent does with it. The commands and the
// client configuration were run from an administrative station of the reference
// Organization on 2026-12-30.
export const productionRepair: readonly Text[] = [
  blank,
  t("## Oprava Aplikace v PROD", "## Repairing an Application in PROD"),
  t(
    "Za běh svých Aplikací v PROD odpovídá Organizace. Když Aplikace nejede, příčinu najde a opraví Admin Organizace se svými agenty a na Lazurio nečeká. Má k tomu ze svého správního stanoviště plný vstup včetně `sudo` na servery s Aplikacemi (`apps-NN`) své Organizace (rozhodnutí 0239, zapíná se v každé Organizaci zvlášť). Stejné pravidlo platí pro servery s kontejnery (`containers-NN`, rozhodnutí 0209), tam vstup zatím nasazený není. Fyzický server, Conglomerate Host ani cizí Prostředí tím nezíská.",
    "The Organization answers for running its Applications in PROD. When an Application does not work, the Organization Admin and their agents find and repair the cause without waiting for Lazurio. For that they have full entry, `sudo` included, from their administrative station to the application hosts (`apps-NN`) of their Organization (decision 0239, turned on in each Organization separately). The same rule holds for the container hosts (`containers-NN`, decision 0209), where the entry is not deployed yet. It gives no entry to the physical server, the Conglomerate Host or another person's Environment.",
  ),
  t(
    "**Ověř, že je vstup zapnutý.** V repozitáři nasazení (samostatný repozitář na GitHubu, obvykle `<org>/infra`, soubor `machines/<server>/owner-overlay.json`) jmenuje `admin_stations` u serveru s Aplikacemi (položka s `kind: apps`) toto Prostředí a nasazení té změny doběhlo. Vstup vede jen odsud, ne z jiného Prostředí, počítače ani telefonu. Server není Prostředí, proto místo pravidla `ssh <id Prostředí>` platí postup níže. Když vstup zapnutý není, připrav ho podle Zapnutí vstupu a jinou cestu nehledej.",
    "**Check that the entry is on.** In the Deployment Repo (a repository of its own on GitHub, usually `<org>/infra`, the file `machines/<server>/owner-overlay.json`) `admin_stations` of the application host (the item with `kind: apps`) names this Environment, and the deployment of that change has finished. The entry leads only from here, not from another Environment, a computer or a phone. The host is not an Environment, so the steps below apply instead of the rule `ssh <environment id>`. When the entry is off, prepare it by Turning the entry on and look for no other way.",
  ),
  t(
    "**Zadání stačí.** „Aplikace nejede, oprav ji“ tě opravňuje vstoupit, číst, restartovat a opravovat. „Zjisti proč“ znamená jen číst. Zeptej se, než smažeš data nebo uděláš jiný krok, který nejde vrátit.",
    "**A brief is enough.** “The Application does not work, repair it” lets you enter, read, restart and repair. “Find out why” means reading only. Ask before you delete data or take any other step that cannot be undone.",
  ),
  blank,
  t(
    "1. Zjisti, co přesně lidé vidí a jestli se to týká jednoho člověka, jedné Aplikace, nebo všech. Najdi příznak v tabulce Co je vidět níže. Když jde jen o přístup, na server nechoď. Do Aplikace se z Prohlížeče Prostředí nepřihlásíš, proto se na obrazovku zeptej člověka. Co jde poznat bez přihlášení, ukáže:",
    "1. Find out what exactly people see and whether it concerns one person, one Application or all of them. Find the symptom in the table What people see below. When it is only about access, stay off the host. The Environment browser cannot sign in to an Application, so ask the person about the screen. What can be told without signing in is shown by:",
  ),
  blank,
  same("```sh"),
  t(
    "curl -sSL -b '' -o /dev/null -w '%{http_code} %{url_effective}\\n' https://<adresa Aplikace>/",
    "curl -sSL -b '' -o /dev/null -w '%{http_code} %{url_effective}\\n' https://<the Application's address>/",
  ),
  same("```"),
  blank,
  t(
    "   `200` na přihlašovací stránce znamená, že brána i přihlášení odpovídají, o samotné Aplikaci to neříká nic. `400` na `auth.lazurio.ai` je chybějící záznam modulu, jen když stránka zmiňuje `redirect_uri` (bez `-o /dev/null` ji vypíšeš). `503` je zavřený vstup.",
    "   `200` on a sign-in page means that the gateway and the sign-in answer; it says nothing about the Application itself. `400` at `auth.lazurio.ai` is a missing module record only when the page names `redirect_uri` (leave out `-o /dev/null` to print it). `503` is a closed entry.",
  ),
  t(
    "2. Přihlas se `ssh -F ~/.ssh/config_apps-01 apps-01` a přečti postupně stav Aplikace, její log, poslední nasazení, bránu s přihlašováním a server:",
    "2. Sign in with `ssh -F ~/.ssh/config_apps-01 apps-01` and read in turn the Application's state, its log, its last deployments, the gateway with the sign-in and the host:",
  ),
  blank,
  same("```sh"),
  same("sudo systemctl status lazurio-app-<slug>.service --no-pager"),
  same(
    'sudo journalctl -u lazurio-app-<slug>.service --since "1 hour ago" --no-pager',
  ),
  same(
    "sudo journalctl -u lazurio-apps-trigger-<slug>.service -n 200 --no-pager",
  ),
  same(
    "sudo systemctl status lazurio-ingress.service lazurio-auth.service --no-pager",
  ),
  same("systemctl --failed --no-pager"),
  same("df -h && free -h"),
  same("```"),
  blank,
  t(
    "3. Spí jen Aplikace, která má v deklaraci `idle_minutes` nebo její server `application_idle_minutes`, a probudí ji první otevření. U ostatních je zastavená služba závada. Restartuj jen to, co opravdu selhalo: `sudo systemctl restart lazurio-app-<slug>.service`.",
    "3. Only an Application with `idle_minutes` in its declaration, or `application_idle_minutes` on its host, sleeps, and the first opening wakes it. For any other a stopped service is a fault. Restart only what really failed: `sudo systemctl restart lazurio-app-<slug>.service`.",
  ),
  t(
    "4. Ověř na serveru, že Aplikace odpovídá cestou, kterou používá brána. Její `health` je v `/var/lib/lazurio/apps/<slug>.json` a zdravá Aplikace vrátí kód `2xx`, třeba `200` nebo `204`:",
    "4. Check on the host that the Application answers on the way the gateway uses. Its `health` is in `/var/lib/lazurio/apps/<slug>.json`, and a healthy Application returns a `2xx` code, such as `200` or `204`:",
  ),
  blank,
  same("```sh"),
  t(
    "sudo curl -sS -o /dev/null -w '%{http_code}\\n' --unix-socket /run/lazurio-apps/<slug>.sock -H 'Host: <adresa Aplikace>' http://localhost<health>",
    "sudo curl -sS -o /dev/null -w '%{http_code}\\n' --unix-socket /run/lazurio-apps/<slug>.sock -H 'Host: <the Application's address>' http://localhost<health>",
  ),
  same("```"),
  blank,
  t(
    "5. Popros člověka, ať Aplikaci otevře. Napiš mu, co bylo příčinou, co jsi změnil a kde je trvalá oprava.",
    "5. Ask the person to open the Application. Tell them the cause, what you changed and where the lasting repair is.",
  ),
  blank,
  t("**Co je vidět**", "**What people see**"),
  blank,
  t(
    "| Co je vidět | Co to znamená | Co udělat |",
    "| What people see | What it means | What to do |",
  ),
  same("| --- | --- | --- |"),
  t(
    "| „K této aplikaci nemáte přístup“ | Aplikace ani server nejsou rozbité. Člověku chybí role v aplikaci nebo aktivní členství. | Na serveru nic neměň. Roli dá Admin Organizace, viz Role v Aplikaci. |",
    "| “No access to this application” | Neither the Application nor the host is broken. The person lacks an application role or active membership. | Change nothing on the host. The Organization Admin gives the role, see Roles in an Application. |",
  ),
  t(
    "| „Přihlášení nemůže pokračovat“ a v textu `redirect_uri` | Aplikace běží, ale chybí její záznam modulu, takže přihlášení nezná její adresu. | Na serveru nic neměň. Admin Organizace otevře Role v aplikaci a zvolí Přidat ke sdílení. Potom tam dá lidem role. |",
    "| The sign-in cannot continue and the text names `redirect_uri` | The Application runs, but its module record is missing, so the sign-in does not know its address. | Change nothing on the host. The Organization Admin opens Application roles and adds the Application for sharing. Then they give people their roles there. |",
  ),
  t(
    "| „Tato aplikace v Organizaci zatím neběží“ nebo chyba certifikátu jen u této adresy | Server tuto adresu nezná. | Porovnej ji s `applications` v repozitáři nasazení. |",
    "| “This application is not running in your Organization yet”, or a certificate error at this address alone | The host does not know this address. | Compare it with `applications` in the Deployment Repo. |",
  ),
  t(
    "| „Aplikace se právě aktualizuje“ | Běží nasazení, nebo po něm zůstal zavřený vstup. | Počkej několik minut. Když to trvá, postupuj podle odstavce Zavřený vstup. |",
    "| “Aplikace se právě aktualizuje” (the Application is being updated) | A deployment is running, or it left the entry closed. | Wait a few minutes. If it lasts, follow the paragraph Closed entry. |",
  ),
  t(
    "| „Přihlášení se nepodařilo dokončit“ | Brána, nebo přihlášení Lazurio účtem. | Přečti log `lazurio-auth.service`. Když služba běží a chyba trvá ve všech Aplikacích, předej ji Lazuriu. |",
    "| “Sign-in could not be finished” | The gateway, or the sign-in with the Lazurio account. | Read the log of `lazurio-auth.service`. If the service runs and the error lasts in every Application, hand it to Lazurio. |",
  ),
  t(
    "| Jiná chyba nebo prázdná stránka (`502`) | Aplikace neběží, padá, nebo má chybu v kódu. | Rozhodne její stav a log. |",
    "| Another error or an empty page (`502`) | The Application does not run, keeps crashing or has a fault in its code. | Its state and log decide. |",
  ),
  t(
    "| Neukládá | Plný disk, nedostupný GitHub, nebo konflikt v datech. | Přečti `df -h`, log Aplikace a `sudo journalctl -u 'lazurio-apps-data@*' -n 100 --no-pager`. Konflikt řeš v Aplikaci a data nemaž. |",
    "| It does not save | A full disk, GitHub out of reach, or a conflict in the data. | Read `df -h`, the Application's log and `sudo journalctl -u 'lazurio-apps-data@*' -n 100 --no-pager`. Resolve a conflict in the Application and delete no data. |",
  ),
  t(
    "| Je pomalá nebo se sama restartuje | Často dochází paměť. První otevření po spánku trvá déle a závada to není. | Porovnej `systemctl show lazurio-app-<slug>.service -p MemoryPeak -p MemoryMax -p NRestarts`. Limit se mění v repozitáři nasazení. |",
    "| It is slow or restarts by itself | Often it runs out of memory. The first opening after sleep takes longer and is no fault. | Compare `systemctl show lazurio-app-<slug>.service -p MemoryPeak -p MemoryMax -p NRestarts`. The limit changes in the Deployment Repo. |",
  ),
  t(
    "| Chybí nová verze | Nasazení čeká, selhalo, nebo se vrátilo. | Postupuj podle oddílu Nová verze a návrat. |",
    "| The new version is missing | The deployment waits, failed or returned. | Follow the section A new version and the way back. |",
  ),
  blank,
  t(
    "**Zavřený vstup.** Při nasazení server Aplikaci zavře a otevře ji, až nová verze prokáže, že běží. Po přerušeném nebo neúspěšném nasazení může zůstat zavřená. Když `/var/lib/lazurio-apps-closed/<slug>` existuje i po několika minutách, spusť `sudo python3 /usr/local/lib/lazurio/apps-runtime.py open <slug>`. Příkaz počká na běžící nasazení, ověří zdraví Aplikace a její data a teprve pak ji otevře. Když odmítne, vypíše kód důvodu: odstraň příčinu a soubor nikdy nemaž ručně. Volby `resolve` a `--remote-head` potvrzují, že jsou data v pořádku, proto se před nimi zeptej.",
    "**Closed entry.** During a deployment the host closes the Application and opens it once the new version has proven that it runs. After an interrupted or failed deployment it may stay closed. When `/var/lib/lazurio-apps-closed/<slug>` still exists after a few minutes, run `sudo python3 /usr/local/lib/lazurio/apps-runtime.py open <slug>`. It waits for a running deployment, checks the Application's health and its data and only then opens it. When it refuses, it prints a reason code: remove the cause and never delete the file by hand. `resolve` and `--remote-head` confirm that the data are in order, so ask before you use them.",
  ),
  blank,
  t(
    "Ruční změna na serveru platí jen do dalšího nasazení. Trvalou opravu dej hned tam, kam patří:",
    "A change by hand on the host holds only until the next deployment. Put the lasting repair at once where it belongs:",
  ),
  blank,
  t("| Příčina | Trvalá oprava |", "| Cause | Lasting repair |"),
  same("| --- | --- |"),
  t(
    "| Jednorázové zastavení nebo pád, který se neopakuje | žádná, stačí zapsat příčinu a čas |",
    "| A one-off stop or crash that does not repeat | none, record the cause and the time |",
  ),
  t(
    "| Kód Aplikace | pull request v repozitáři Aplikace, sloučí a vydá ho Správce modulu |",
    "| The Application's code | a pull request in the Application's repository, merged and released by the Module Maintainer |",
  ),
  t(
    "| Nasazená verze, limit, tajný údaj nebo jiné nastavení serveru | pull request v repozitáři nasazení, tajný údaj jen přes trezor Organizace |",
    "| The deployed version, a limit, a secret or another setting of the host | a pull request in the Deployment Repo, a secret only through the Organization's vault |",
  ),
  t(
    "| Část, kterou dodává Lazurio: přihlášení účtem, brána, nasazování, síť a server, na který se nedostaneš | issue pro Lazurio podle `manual/troubleshooting.md`: čas, příznak, chybový výpis a co už jsi zkusil, bez tajných údajů a dat lidí |",
    "| A part Lazurio delivers: the sign-in with the account, the gateway, deploying, the network and a host you cannot reach | an issue for Lazurio by `manual/troubleshooting.md`: the time, the symptom, the error output and what you already tried, without secrets and people's data |",
  ),
  blank,
  t(
    "Na serveru se dostaneš k živým datům Aplikací, jejich tajným údajům i klíčům brány. Čti jen to, co k opravě potřebuješ, a nic z toho nekopíruj do chatu, issue ani logu. Pravidla firewallu na serveru ani ve stanovišti ručně neměň, zastavilo by to každé další nasazení. Při útoku nebo výpadku smí provozovatel serverů vstup dočasně zavřít. Hned to oznámí Vlastníkovi Organizace a jen ten rozhodne o novém otevření.",
    "On the host you reach the Applications' live data, their secrets and the gateway's keys. Read only what the repair needs and copy none of it into a chat, an issue or a log. Never change firewall rules by hand, on the host or on the station: it would stop every later deployment. During an attack or an outage the operator of the servers may close the entry temporarily. They tell the Organization Owner at once, and only the Owner decides when it opens again.",
  ),
  blank,
  t("### Nová verze a návrat", "### A new version and the way back"),
  t(
    "Režim Aplikace je v `applications` v repozitáři nasazení. Pevná verze má `tag` a `commit`. Nasazení po merge má `release.mode: on-merge` a platí jen tam, kde ho deklarace má.",
    "The Application's mode is in `applications` in the Deployment Repo. A pinned version has `tag` and `commit`. Deployment after a merge has `release.mode: on-merge` and holds only where the declaration has it.",
  ),
  blank,
  t("| | Pevná verze | Po merge |", "| | Pinned version | After a merge |"),
  same("| --- | --- | --- |"),
  t(
    "| Vydání | Pull request v repozitáři nasazení s novým `tag` a `commit` podle oddílu Aplikace. | Merge do větve `release.branch`. Server ji čte zhruba po pěti minutách a nasadí ji, až projdou `required_checks`. Kontroly musí proběhnout i na výsledném commitu ve větvi, ne jen v pull requestu. |",
    "| Release | A pull request in the Deployment Repo with the new `tag` and `commit`, by the section Applications. | A merge to the branch `release.branch`. The host reads it about every five minutes and deploys it once `required_checks` pass. The checks must run on the resulting commit of the branch too, not only in the pull request. |",
  ),
  t(
    "| Návrat | Pull request s předchozím `tag` a `commit`. Když spěchá, nejdřív na serveru `sudo python3 /usr/local/lib/lazurio/apps-runtime.py rollout <slug> <předchozí commit>`. Další nasazení vrátí verzi z deklarace, proto pull request otevři hned. | Commit, který změnu ruší (`git revert`), stejnou cestou jako vydání. Ruční `rollout` tu server odmítne. |",
    "| The way back | A pull request with the previous `tag` and `commit`. When it is urgent, first run on the host `sudo python3 /usr/local/lib/lazurio/apps-runtime.py rollout <slug> <previous commit>`. The next deployment brings the declared version back, so open the pull request at once. | A commit that undoes the change (`git revert`), the same way as a release. The host refuses a manual `rollout` here. |",
  ),
  blank,
  t(
    "**Co opravdu běží,** řekne `readlink /srv/lazurio/apps/<slug>/current`: cesta končí commitem. Výsledek posledního nasazení po merge je v `sudo cat /var/lib/lazurio/apps/<slug>/trigger.json`:",
    "**What really runs** is told by `readlink /srv/lazurio/apps/<slug>/current`: the path ends with the commit. The outcome of the last deployment after a merge is in `sudo cat /var/lib/lazurio/apps/<slug>/trigger.json`:",
  ),
  blank,
  t(
    "- `deployed` nebo `up-to-date`: běží nejnovější commit větve.",
    "- `deployed` or `up-to-date`: the branch's newest commit runs.",
  ),
  t(
    "- `checks-pending` nebo `checks-failed`: čeká se na kontroly na GitHubu, nebo neprošly. Oprav je v repozitáři Aplikace.",
    "- `checks-pending` or `checks-failed`: the checks on GitHub are not finished, or did not pass. Repair them in the Application's repository.",
  ),
  t(
    "- `returned`: nová verze nenaběhla a server vrátil předchozí. Lidem ale může zůstat zavřená, když se nepotvrdilo, že mezitím neodešla žádná data. Než řekneš, že funguje, ověř, že `/var/lib/lazurio-apps-closed/<slug>` neexistuje, a v nejnovějším záznamu v `/var/lib/lazurio/apps/<slug>/rollouts/` přečti `entry` a `data_hold` (`reason` musí být prázdný). Jinak postupuj podle odstavce Zavřený vstup. Příčinu hledej v logu Aplikace z času nasazení a v její odpovědi na kontrolu zdraví (`health`). Stejný commit už server znovu nezkusí (`held`), oprava je nový commit.",
    "- `returned`: the new version did not start and the host returned the previous one. It may stay closed to people, though, when it was not confirmed that no data were sent meanwhile. Before you say that it works, check that `/var/lib/lazurio-apps-closed/<slug>` does not exist, and in the newest record in `/var/lib/lazurio/apps/<slug>/rollouts/` read `entry` and `data_hold` (`reason` must be empty). Otherwise follow the paragraph Closed entry. Look for the cause in the Application's log from the time of the deployment and in its answer to the health check (`health`). The host does not try the same commit again (`held`); the repair is a new commit.",
  ),
  t(
    "- `paused` nebo `error`: důvod je v `code` a Aplikace může být zavřená, ověř to stejně. Když jde o připojení ke GitHubu nebo o server, předej ho Lazuriu.",
    "- `paused` or `error`: the reason is in `code` and the Application may be closed, check it the same way. When it is about the connection to GitHub or about the host, hand it to Lazurio.",
  ),
  blank,
  t(
    "**Návrat kódu nevrací data.** Data, která nová verze změnila jen při nepovedeném startu, vrátí server sám. Co zapsala potom, zůstává i po návratu. Příkaz pro obnovu dat zatím není: zjisti rozsah, nic nepřepisuj a postup předlož Adminovi Organizace k rozhodnutí.",
    "**Returning the code does not return the data.** Data that the new version changed only during a failed start are returned by the host itself. What it wrote later stays even after the return. There is no command for restoring data yet: find the extent, overwrite nothing and put the steps to the Organization Admin to decide.",
  ),
  blank,
  t(
    "**Změny zkoušej mimo server,** v DEV a STAGING podle skillů `new-module` a `module-standard`. Pozor na STAGING: dokud zápis dat nepřevzala Aplikace, zapisuje do skutečných dat.",
    "**Try changes away from the host,** in DEV and STAGING by the skills `new-module` and `module-standard`. Mind STAGING: until the Application has taken over writing the data, it writes to the real ones.",
  ),
  blank,
  t("### Zapnutí vstupu", "### Turning the entry on"),
  t(
    "1. Ověř podmínku: server s Aplikacemi si certifikát pro každou Aplikaci získává sám a v deklaraci nemá `dns01_provider`. Jinak musí nejdřív proběhnout tento převod.",
    "1. Check the condition: the application host gets a certificate for each Application itself and its declaration has no `dns01_provider`. Otherwise that conversion comes first.",
  ),
  t(
    "2. Ve stanovišti přečti veřejný klíč `~/.ssh/lazurio-environment-ed25519.pub`. Soukromý klíč nečti ani nikam nekopíruj.",
    "2. On the station read the public key `~/.ssh/lazurio-environment-ed25519.pub`. Never read the private key or copy it anywhere.",
  ),
  t(
    "3. Připrav pull request v repozitáři nasazení: do `admin_stations` serveru s Aplikacemi přidej jméno Prostředí (`machine`), číselné GitHub ID člověka, kterému je přidělené (`github_id`), a veřejný klíč (`ssh_public_key`). Jeden pull request přidá nebo odebere jedno stanoviště a nese i `firewall_transition` pro obě strany. Sloučí ho Vlastník Organizace.",
    "3. Prepare a pull request in the Deployment Repo: add to `admin_stations` of the application host the Environment's name (`machine`), the numeric GitHub ID of the person it is assigned to (`github_id`) and the public key (`ssh_public_key`). One pull request adds or removes one station and carries `firewall_transition` for both sides. The Organization Owner merges it.",
  ),
  t(
    "4. Po nasazení zapiš ve stanovišti `~/.ssh/known_hosts_apps-01` s adresou serveru z deklarace a jeho klíčem z posledního odečtu (`workspace_guests[].ssh_host_key`) a `~/.ssh/config_apps-01` podle vzoru. Klíč serveru nikdy nepřijímej naslepo ani nezjišťuj přes `ssh-keyscan`.",
    "4. After the deployment write on the station `~/.ssh/known_hosts_apps-01` with the host's address from the declaration and its key from the latest readback (`workspace_guests[].ssh_host_key`), and `~/.ssh/config_apps-01` by the template. Never accept the host's key blindly or find it with `ssh-keyscan`.",
  ),
  blank,
  same("```"),
  same("Host apps-01"),
  t("  HostName <adresa serveru>", "  HostName <the host's address>"),
  same("  User apps-01"),
  same("  IdentityFile ~/.ssh/lazurio-environment-ed25519"),
  same("  IdentitiesOnly yes"),
  same("  StrictHostKeyChecking yes"),
  same("  UserKnownHostsFile ~/.ssh/known_hosts_apps-01"),
  same("```"),
  blank,
  t(
    "5. Když člověku skončí role Admina Organizace nebo stanoviště dostane někdo jiný, stejnou cestou ho hned odeber.",
    "5. When the person's Organization Admin role ends or the station goes to someone else, remove it at once the same way.",
  ),
];

export const productionGlossary: readonly Text[] = [
  t(
    "| Role v aplikaci | Uživatel aplikace a Admin aplikace. Neudělují přístup ke zdrojům. |",
    "| Application role | Application User or Application Admin. Neither grants source access. |",
  ),
  t(
    "| Modul | Oblast práce s vlastním repozitářem. |",
    "| Module | An area of work with its own repository. |",
  ),
  t(
    "| Aplikace | Vydaná a sestavená aplikace modulu pro uživatele Organizace. |",
    "| Application | A built release of a module app for Organization users. |",
  ),
  t(
    "| DEV, STAGING, PROD | Vývojový náhled, stabilní verze v Prostředí, vydaná Aplikace. |",
    "| DEV, STAGING, PROD | Development preview, stable version in the Environment, released Application. |",
  ),
  t(
    "| Generace V0–V4 | Umístění dat modulu, viz `manual/mechanisms.md`. |",
    "| Generations V0–V4 | Location of module data, see `manual/mechanisms.md`. |",
  ),
  t(
    "| Hostitel aplikací | Spouští vydané Aplikace mimo Prostředí. |",
    "| Application host | Runs releases outside Environments. |",
  ),
  t(
    "| Služby serveru | Podpůrné služby Organizace mimo Prostředí. |",
    "| Server services | Organization infrastructure outside Environments. |",
  ),
];

export const productionApplicationRoles: readonly Text[] = [
  blank,
  t("### Role v Aplikaci", "### Roles in an Application"),
  t(
    "Role nastavuje oprávněný člověk v Přehledu Organizace. Otevři ověřenou stránku a vysvětli kroky. Nikdy nepoužívej vlastní token ani přímé volání Auth. Bez oprávnění připrav žádost Adminovi.",
    "An authorized person manages roles in the Organization overview. Open the verified page and explain the steps. Never substitute your token or call Auth directly. Without authorization prepare an Admin request.",
  ),
  t(
    "Ověř nasazenou správu rolí, veřejné cesty Auth, adresář, scope, členství, klienta Hostitele aplikací a skutečně běžící Aplikaci. Ověř autoritu podle začátku této kapitoly. Cesta `admin` čeká na podporované přihlášení a živé ověření. U `owner` Auth znovu ověřuje Vlastníka na GitHubu a zároveň ho musí jako Vlastníka vést samo Lazurio. Odpověď „Tuto změnu udělat nemůžete“ znamená, že ho tak nevede: změnu udělá jiný Vlastník, kterému projde, jinak ji předej Lazuriu.",
    "Verify deployed role management, public Auth routes, directory, scope, membership, Application host client and running Application. Check authority at the start of this chapter. The `admin` route requires supported sign-in and live verification. Under `owner` Auth rechecks GitHub ownership, and Lazurio itself must also hold the person as an Owner. The answer “You can't make this change” means that it does not: another Owner whose change passes makes it, otherwise hand it to Lazurio.",
  ),
  t(
    "Admin Organizace spravuje všechny moduly. Jen on poprvé potvrdí záznam z `modules.manifest.json` s číselným ID repozitáře. Záznam nedokládá nasazení. Správce nebo Přispěvatel modulu smí spravovat role jen vlastního už evidovaného modulu s nasazeným `module_role_observer_*` a živým grantem (`gh api repos/<org>/<repo> --jq .permissions`). Členství, Čtenář ani Admin aplikace nestačí.",
    "The Organization Admin manages all modules and alone confirms a new record from `modules.manifest.json` with its numeric repository ID. A record does not prove deployment. Module Maintainers and Contributors can manage roles only for their own recorded module with deployed `module_role_observer_*` and live grant (`gh api repos/<org>/<repo> --jq .permissions`). Membership, Module Reader or Application Admin alone is insufficient.",
  ),
  t(
    "V Přehledu Organizace otevři Moduly → Role v aplikaci. Člověku pošli přímý odkaz `https://dashboard.lazurio.ai/orgs/<Organizace>/applications/<modul>`, Organizaci piš malými písmeny podle adresy Přehledu. Otevře ho ve vlastním prohlížeči. Ověř Organizaci z registrace a modul podle `id` v `lazurio.module.json`. Člověk vybere správného aktivního člena s Lazurio účtem a roli Uživatel aplikace nebo Admin aplikace. Celou Organizaci jen na výslovný pokyn, nikdy místo Teamu. Nepodporovaný grant přiznej.",
    "In the Organization overview open Modules → Application roles. Send the person the direct link `https://dashboard.lazurio.ai/orgs/<organization>/applications/<module>`, the Organization in lower case as in the overview's address. They open it in their own browser. Verify registration and module `id` in `lazurio.module.json`. The person selects the correct active member with a Lazurio account and Application User or Application Admin. Whole Organization requires explicit instruction and never replaces a Team. Report unsupported grants.",
  ),
  t(
    "Po přihlášení a potvrzení ověř účinnou roli i její zdroj. Vyšší role vyhrává. Při konfliktu `generation` nebo `incarnation` znovu načti stav. I po odebrání prověř zděděný přístup. Ověř novou relaci a skutečné odmítnutí po doběhnutí tokenů a spojení (až 5 minut, u MCP do konce platnosti tokenu). Diagnostický `environment-full` vyžaduje samostatný grant Admina Organizace. Výsledek nebo překážku zapiš do žádosti bez tokenů.",
    "After sign-in and confirmation read back the effective role and source. Higher roles prevail. Reload on `generation` or `incarnation` conflict. Check inherited access even after removal. Verify a fresh session and actual denial once tokens and connections expire (up to five minutes, MCP until token expiry). Diagnostic `environment-full` requires a separate Organization Admin grant. Record outcome or blocker in the request without tokens.",
  ),
];
