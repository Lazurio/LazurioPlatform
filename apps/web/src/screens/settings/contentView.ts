import type {
  ContentItem,
  ContentJob,
  ContentList,
  InstallAnswer,
} from "@lazurio/platform/launchpad/content-client";
import {
  type ContentRow,
  type ContentView,
  contentFact,
  contentView,
  jobStops,
  prepareContext,
  preparePrompt,
  sameRef,
} from "@lazurio/platform/launchpad/content-view";
import {
  contentBlockedBy,
  resolveOf,
  type TourFacts,
} from "@lazurio/platform/launchpad/first-run";
import type { MessageKey } from "@lazurio/platform/launchpad/messages";

type Copy = Readonly<Record<MessageKey, string>>;

/** What lives in the Environment and its last preparation. */
export type ContentReading = Readonly<{
  list: ContentList;
  job: ContentJob | null;
  /** The stopped Organizations the person's own account may prepare. */
  preparers: readonly string[];
}>;

/** One item with what an agent in Chat would be told of it; null where there
 * is nothing to hand over. */
export type PreparedRow = ContentRow &
  Readonly<{ conflict: boolean; prompt: string | null }>;

/** The rows of the Environment's content and what the person can do with
 * them, by the Launchpad's own rules (`content-view.ts`, `first-run.ts`).
 * `facts` is null until they are known: then nothing is offered. */
export function contentRows(
  { list, job, preparers }: ContentReading,
  facts: TourFacts | null,
  copy: Copy,
): Omit<ContentView, "rows"> & Readonly<{ rows: readonly PreparedRow[] }> {
  const stopOf = (item: ContentItem) =>
    job === null
      ? undefined
      : jobStops(job).find((stop) => sameRef(stop.item, item));
  const view = contentView(list, job, copy, {
    github: facts?.github ?? "unknown",
    blockedBy: facts === null ? "unknown" : contentBlockedBy(facts),
    resolveOf: (item) =>
      resolveOf({
        ai: facts?.ai ?? "unknown",
        code: stopOf(item)?.code ?? null,
        rootAccess:
          item.kind === "organization" && preparers.includes(item.login),
        audience: facts?.audience,
      }),
  });
  return {
    ...view,
    rows: view.rows.map((row) => {
      const { item } = row;
      const conflict =
        item.state === "present" && item.reason === "organization-conflict";
      const context =
        row.failure?.resolve === "chat"
          ? prepareContext(list, job, copy, item)
          : null;
      return {
        ...row,
        conflict,
        prompt:
          conflict && item.kind === "organization"
            ? preparePrompt(
                {
                  kind: "organization",
                  name: item.name ?? item.login,
                  login: item.login,
                  conflict: true,
                },
                null,
                copy,
              )
            : context === null
              ? null
              : preparePrompt(context.target, context.failure, copy),
      };
    }),
  };
}

export const contentFactOf = ({ list, job }: ContentReading) =>
  contentFact(list, job);

/** Why a preparation did not start; null where it did. */
export function installProblem(
  answer: InstallAnswer,
  copy: Copy,
): string | null {
  switch (answer.kind) {
    case "started":
    case "running":
      return null;
    case "refused":
      return answer.reason === "ai-missing"
        ? copy.contentRefusedAi
        : copy.contentRefused;
    case "failed":
      return copy.contentStartFailed;
  }
}
