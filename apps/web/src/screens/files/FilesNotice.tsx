import { useAtomRefresh } from "@effect/atom-react";
import type { FilesState } from "@lazurio/platform/launchpad/files-view";
import { useGT } from "gt-react";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader } from "~/components/ui/empty";
import { navigate } from "~/host/host";
import { folderAtom } from "./filesAtoms";

/** Why there is no folder to show, and what can be done about it. */
export function FilesNotice({
  at,
  kind,
}: Readonly<{
  at: string;
  kind: Exclude<FilesState["kind"], "loaded" | "file">;
}>) {
  const gt = useGT();
  const retry = useAtomRefresh(folderAtom(at));
  return (
    <Empty size="compact">
      <EmptyHeader>
        <EmptyDescription role="status">
          {kind === "missing"
            ? gt`This folder or file does not exist.`
            : kind === "unavailable"
              ? gt`The Documents folder cannot be used: it is not a folder, or it is a link to the home folder or the Lazurio Folder. An agent can fix it on request.`
              : gt`The folder could not be read.`}
        </EmptyDescription>
      </EmptyHeader>
      {kind === "missing" ? (
        <Button variant="outline" onClick={() => navigate("")}>
          {gt`Open Files`}
        </Button>
      ) : kind === "failed" ? (
        <Button variant="outline" onClick={retry}>
          {gt`Try again`}
        </Button>
      ) : null}
    </Empty>
  );
}
