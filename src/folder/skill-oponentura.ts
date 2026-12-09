import type { Text } from "./render";

// `oponentura` (decision F14, proposed addendum of 2026-11-29): before a
// person decides on a proposed mechanism, a model of another vendor designs its
// own way without seeing the author's, the author compares both, and a list of
// what to delete is a required output (the Environment's owner, 2026-12-02,
// after a trial of the full council on 2026-11-30). The review approves
// nothing and verifies nothing.

const t = (cs: string, en: string): Text => ({ cs, en });
const blank = t("", "");

export const oponenturaDescription = t(
  "Použij, než předložíš člověku k rozhodnutí návrh mechanismu, včetně mechanismu, který dělá nevratné kroky nebo otevírá nový kanál dat nebo přístupu: návrh nejdřív projde oponenturou modelu jiného dodavatele, která hledá nejjednodušší řešení a ubírá složitost. Jednotlivý nevratný úkon na slovo člověka řídí pravidla Publikace a jeho věta, ne tato dovednost. Nepoužívej na opravu chyby, úpravu vzhledu ani práci podle hotového standardu.",
  "Use before you put a proposed mechanism to a person for a decision, including one that takes irreversible steps or opens a new channel for data or access: the proposal first goes through an opposing review by a model of another vendor, which looks for the simplest solution and takes complexity away. A single irreversible act on the person's word is governed by the Publication rules and their sentence, not by this skill. Do not use it for a bug fix, a visual change or work by an existing standard.",
);

export const oponentura: readonly Text[] = [
  t(
    "Autor vidí svůj návrh zevnitř a snadno se ukotví na prvním nápadu. Proto oponent jiného dodavatele navrhne vlastní cestu dřív, než uvidí tu tvou, a ty pak obě porovnáš.",
    "The author sees a proposal from the inside and easily anchors on the first idea. So an opponent of another vendor designs its own way before it sees yours, and then you compare both.",
  ),
  blank,
  t("## Zadej oponenturu", "## Commission the review"),
  t(
    "1. **Nejdřív si zapiš vlastní náčrt** a předpoklad, na kterém stojí. Do porovnání ho neměň.",
    "1. **First write down your own sketch** and the assumption it rests on. Do not change it until the comparison.",
  ),
  t(
    "2. **Zadej práci modelu jiného dodavatele** jako novému agentovi bez historie vlákna: v T3 Code `delegate_task` s jiným providerem a rolí `review`, jinde podagentem harnessu. Použij předplatné Prostředí; placené API jen se souhlasem uživatele.",
    "2. **Give the work to a model of another vendor** as a new agent without your thread's history: in T3 Code `delegate_task` with another provider and the role `review`, elsewhere a subagent of your harness. Use the Environment's subscription; a paid API only with the user's consent.",
  ),
  t(
    "3. **Pošli mu** zadání člověka doslova, dnešní stav a doložená omezení, přesný commit (předem stáhni `origin/main`) a cesty ke kódu a podkladům. **Nepošli** svůj náčrt, doporučení, obhajobu, odhady ani historii vlákna.",
    "3. **Send it** the person's request verbatim, today's state and the documented constraints, the exact commit (fetch `origin/main` beforehand) and paths to the code and the documents. **Do not send** your sketch, recommendation, defence, estimates or the thread's history.",
  ),
  t(
    "4. **Vždy uveď:** jen čti soubory a git na daném commitu (`git show <commit>:<cesta>`, `git grep <vzor> <commit>`), nic neměň ani nespouštěj, nevstupuj do Prostředí, nic nezveřejňuj a jména zákazníků nepřebírej.",
    "4. **Always state:** read only files and git at the given commit (`git show <commit>:<path>`, `git grep <pattern> <commit>`), change and run nothing, enter no Environment, publish nothing and carry no customers' names over.",
  ),
  t(
    "5. **Chtěj vlastní cestu** a k ní možnosti „nechat, jak je, nebo použít, co už je“ a „jen odebírat“; co po každé zůstane v kódu a po pádu v půlce; **seznam mazání**: soubor nebo oddíl, proč existuje a doklad, že ho nic nepoužívá. U sporných tvrzení soubor, řádky a commit, odhady a „nevím“ zvlášť.",
    "5. **Ask for its own way**, and beside it the options “leave it as it is or use what exists” and “only take away”; what each leaves in the code and after a failure halfway; **a deletion list**: file or section, why it exists and evidence that nothing uses it. For disputable claims the file, lines and commit, with estimates and “I do not know” kept apart.",
  ),
  blank,
  t("## Porovnej a předlož", "## Compare and put it forward"),
  t(
    "- **Polož oběma cestám stejné otázky:** nejjednodušší řešení, co ubrat místo přidat, které pojistky jsou nutné, co po pádu v půlce, co nemá oporu ve zdroji. Ukaž, kde se doplňují, kde si odporují a který doložený předpoklad mění volbu.",
    "- **Ask both ways the same questions:** the simplest solution, what to take away instead of add, which safeguards are necessary, what is left after a failure halfway, what has no support in the source. Show where they complement each other, where they contradict and which documented assumption changes the choice.",
  ),
  t(
    "- **Ověř ve zdroji** námitky, které mění volbu, a každého kandidáta na smazání. Názor měň jen na doložený důkaz, ne podle počtu hlasů.",
    "- **Check in the source** the objections that change the choice and every deletion candidate. Change your view only on documented evidence, never by the number of votes.",
  ),
  t(
    "- **Druhé volání** jen pro pojmenovaný, ověřitelný spor s velkým dopadem: oponent dostane sporný bod a dotčené části obou cest.",
    "- **A second call** only for a named, checkable dispute with a large impact: the opponent gets the disputed point and the parts of both ways it touches.",
  ),
  t(
    "- **Člověku předlož tabulku, ne hlasování.** Vždy v ní ukaž celou cestu oponenta i svůj zapečetěný náčrt, ne jen vítěze. K tomu varianty včetně „nedělat nic“ a nejjednodušší, u každé co přidá, co ubere, co po ní zůstane v kódu, cenu (kola práce, migrace, nevratné kroky) a co se neví; které námitky jsi vzal a proč ostatní ne; odkaz na oponenturu. Musí jít rozhodnout bez čtení oponentury.",
    "- **Put a table to the person, not a vote.** Always show in it the opponent's whole way and your sealed sketch, not only the winner. Beside them the variants, “do nothing” and the simplest among them, each with what it adds, what it takes away, what it leaves in the code, its cost (rounds of work, migrations, irreversible steps) and what is not known; which objections you took and why not the rest; a link to the review. It must be possible to decide without reading the review.",
  ),
  t(
    "- **Ověřený seznam mazání** zapiš jako issue do repozitáře, kterému kód patří; oponentura sama nic nemaže.",
    "- **Write the checked deletion list** as an issue in the repository that owns the code; the review itself deletes nothing.",
  ),
  t(
    "- **Když model jiného dodavatele chybí**, řekni uživateli, co chybí, a nech návrh rozpracovaný.",
    "- **When no model of another vendor is available**, tell the user what is missing and leave the proposal in progress.",
  ),
  blank,
  t(
    "Oponentura není ověření ani schválení: zkouška na zkušební osobě, posudek pull requestu a pravidla Publikace platí dál. Podklady se jmény zákazníků nepatří do veřejného repozitáře.",
    "The review is neither verification nor approval: a trial on a test persona, the review of a pull request and the Publication rules still apply. Material with customers' names does not belong in a public repository.",
  ),
];
