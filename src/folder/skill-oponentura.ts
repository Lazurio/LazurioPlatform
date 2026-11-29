import type { Text } from "./render";

// `oponentura` (decision F14, proposed addendum of 2026-11-29): before a
// person decides on a proposed mechanism, a model of another vendor reviews
// it, looking for the simplest solution and for what can be taken away
// instead of more machinery, at the request of the Environment's owner of
// 2026-11-29. The skill's own text went through such a review. The review
// approves nothing and verifies nothing.

const t = (cs: string, en: string): Text => ({ cs, en });
const blank = t("", "");

export const oponenturaDescription = t(
  "Použij, než předložíš člověku k rozhodnutí návrh mechanismu, včetně mechanismu, který dělá nevratné kroky nebo otevírá nový kanál dat nebo přístupu: návrh nejdřív projde oponenturou modelu jiného dodavatele, která hledá nejjednodušší řešení a ubírá složitost. Jednotlivý nevratný úkon na slovo člověka řídí pravidla Publikace a jeho věta, ne tato dovednost. Nepoužívej na opravu chyby, úpravu vzhledu ani práci podle hotového standardu.",
  "Use before you put a proposed mechanism to a person for a decision, including one that takes irreversible steps or opens a new channel for data or access: the proposal first goes through an opposing review by a model of another vendor, which looks for the simplest solution and takes complexity away. A single irreversible act on the person's word is governed by the Publication rules and their sentence, not by this skill. Do not use it for a bug fix, a visual change or work by an existing standard.",
);

export const oponentura: readonly Text[] = [
  t(
    "Autor návrhu svému řešení věří a vidí ho zevnitř. Oponent jiného dodavatele ho nezná a nemá důvod ho bránit, takže najde jednodušší cestu, zbytečnou pojistku i tvrzení bez opory. Tvoje práce je dát mu podklady, ne svůj závěr, a jeho námitky pak poctivě vypořádat.",
    "The author of a proposal believes in it and sees it from the inside. An opponent of another vendor does not know it and has no reason to defend it, so it finds a simpler way, a needless safeguard and a claim without support. Your job is to give it the material, not your conclusion, and then to settle its objections honestly.",
  ),
  blank,
  t("## Zadej oponenturu", "## Commission the review"),
  t(
    "1. **Vyber model jiného dodavatele** a zadej mu práci jako nového agenta bez historie tvého vlákna: v T3 Code `delegate_task` s jiným providerem a rolí `review`, jinde podagentem tvého harnessu s modelem jiného dodavatele. Použij předplatné, které Prostředí má; placené API jen se souhlasem uživatele. Žádný nový nástroj ani registr nezakládej.",
    "1. **Pick a model of another vendor** and give it the work as a new agent without your thread's history: in T3 Code `delegate_task` with another provider and the role `review`, elsewhere a subagent of your harness on another vendor's model. Use the subscription the Environment has; a paid API only with the user's consent. Create no new tool or registry.",
  ),
  t("2. **Pošli mu podklady:**", "2. **Send it the material:**"),
  t(
    "   - zadání člověka doslova, ne jeho výklad;",
    "   - the person's request verbatim, not your reading of it;",
  ),
  t(
    "   - přesný commit, na kterém kód posuzuje (sám předem stáhni `origin/main` a uveď jeho hash), a cesty ke kódu a k podkladům, nepřevyprávěné; oponent je čte jen čtením (`git show <commit>:<cesta>`, `git grep <vzor> <commit>`);",
    "   - the exact commit the code is reviewed at (fetch `origin/main` yourself beforehand and give its hash), and paths to the code and the documents, not retold; the opponent only reads them (`git show <commit>:<path>`, `git grep <pattern> <commit>`);",
  ),
  t(
    "   - popis toho, jak návrh funguje.",
    "   - a description of how the proposal works.",
  ),
  t(
    "3. **Nepošli mu** svoje doporučení, obhajobu, odhady cen ani historii vlákna. Oponent, který zná tvůj závěr, ho spíš potvrdí.",
    "3. **Do not send it** your recommendation, its defence, your cost estimates or the thread's history. An opponent that knows your conclusion tends to confirm it.",
  ),
  t(
    "4. **V zadání vždy výslovně uveď:** nic neměň, nespouštěj nic kromě čtení souborů a gitu na daném commitu, nevstupuj do Prostředí a nic nezveřejňuj; jména zákazníků z podkladů nepřebírej.",
    "4. **Always state in the request:** change nothing, run nothing but reading files and git at the given commit, enter no Environment and publish nothing; do not carry customers' names over from the material.",
  ),
  t(
    "5. **Ptej se pochybností,** ne otázkou na ano nebo ne:",
    "5. **Ask with doubt,** not with a yes-or-no question:",
  ),
  t(
    "   1. Jaké nejjednodušší řešení splní totéž?",
    "   1. What is the simplest solution that achieves the same?",
  ),
  t(
    "   2. Co se dá ubrat místo přidat?",
    "   2. What can be taken away instead of added?",
  ),
  t(
    "   3. Které pojistky jsou nutné a které navíc?",
    "   3. Which safeguards are necessary and which are extra?",
  ),
  t(
    "   4. Co zůstane po pádu v půlce a jak bezpečně pokračovat?",
    "   4. What is left after a failure halfway, and how does it continue safely?",
  ),
  t(
    "   5. Která tvrzení nemají oporu ve zdroji?",
    "   5. Which claims have no support in the source?",
  ),
  t(
    "6. **Chtěj odpověď v tomto tvaru:**",
    "6. **Ask for the answer in this shape:**",
  ),
  t(
    "   - doporučení ve 3–5 větách;",
    "   - a recommendation in 3–5 sentences;",
  ),
  t(
    "   - varianty, u každé co mění, cena, riziko a **co po ní zůstane v kódu**;",
    "   - the variants, each with what it changes, its cost, its risk and **what it leaves in the code**;",
  ),
  t(
    "   - u každého tvrzení, které jde zpochybnit, zdroj (soubor, řádky, commit), odděleně co ví a co odhaduje;",
    "   - for every claim that can be questioned, its source (file, lines, commit), keeping what it knows apart from what it estimates;",
  ),
  t(
    "   - „nevím“ je platná odpověď.",
    "   - “I do not know” is a valid answer.",
  ),
  blank,
  t("## Připrav návrh k rozhodnutí", "## Prepare the proposal for a decision"),
  t(
    "- **Námitky oponenta ověř ve zdroji sám**, aspoň ty, které ovlivňují volbu. Potvrzenou chybu oprav, i ve starším podkladu.",
    "- **Check the opponent's objections in the source yourself**, at least those that change the choice. Fix a confirmed error, in an older document too.",
  ),
  t(
    "- **Člověku předlož:** doporučení; varianty včetně nejjednodušší; u každé námitky, co jsi vzal a proč jsi zbytek odmítl; co z dnešního stavu odpadne; cenu (kola práce, migrace, nevratné kroky); co se neví a kdo to ví; odkaz na oponenturu. Musí jít rozhodnout bez čtení oponentury.",
    "- **Put to the person:** the recommendation; the variants, the simplest among them; for each objection, what you took and why you refused the rest; what of today's state goes away; the cost (rounds of work, migrations, irreversible steps); what is not known and who knows it; a link to the review. It must be possible to decide without reading the review.",
  ),
  t(
    "- **Oponentura není ověření.** Zkouška na zkušební osobě nebo živý doklad je samostatný krok.",
    "- **The review is no verification.** A trial on a test persona or live evidence is a separate step.",
  ),
  t(
    "- **Podklady se jmény zákazníků** nepatří do veřejného repozitáře.",
    "- **Material with customers' names** does not belong in a public repository.",
  ),
  blank,
  t("## Kdy hotovo", "## When it is done"),
  t(
    "- Návrh předlož až po oponentuře a po vypořádání každé námitky: zapracované, nebo věcně odmítnuté.",
    "- Put the proposal forward only after the review and after every objection is settled: taken in, or refused with a reason.",
  ),
  t(
    "- **Když model jiného dodavatele není dostupný**, řekni uživateli, co chybí, a nech návrh rozpracovaný.",
    "- **When no model of another vendor is available**, tell the user what is missing and leave the proposal in progress.",
  ),
  blank,
  t(
    "Oponentura nic neschvaluje. Posudek pull requestu, review kódu a pravidla Publikace platí dál.",
    "The review approves nothing. The review of a pull request, code review and the Publication rules still apply.",
  ),
];
