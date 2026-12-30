import { useAtomRefresh } from "@effect/atom-react";
import type { FilesState } from "@lazurio/platform/launchpad/files-view";
import { useGT } from "gt-react";
import { Notice } from "~/components/Notice";
import { Button } from "~/components/ui/button";
import { navigate } from "~/host/host";
import { folderAtom } from "./filesAtoms";
import type { Spot } from "./filesView";

/** Over a list that could not be read again. */
export function OldList({ at }: Readonly<{ at: string }>) {
  const gt = useGT();
  const retry = useAtomRefresh(folderAtom(at));
  return (
    <div
      role="status"
      className="mb-4.5 flex flex-wrap items-center gap-3 text-muted-foreground text-sm"
    >
      {gt`The folder could not be read again, so what you see may be out of date.`}
      <Button variant="outline" onClick={retry}>
        {gt`Try again`}
      </Button>
    </div>
  );
}

/** Why there is no folder to show, and what can be done about it. */
export function FilesNotice({
  at,
  root,
  kind,
}: Readonly<{
  at: string;
  root: Spot["root"];
  kind: Exclude<FilesState["kind"], "loaded" | "file">;
}>) {
  const gt = useGT();
  const retry = useAtomRefresh(folderAtom(at));
  return (
    <Notice
      action={
        kind === "missing" ? (
          <Button variant="outline" onClick={() => navigate("")}>
            {gt`Open Files`}
          </Button>
        ) : kind === "failed" ? (
          <Button variant="outline" onClick={retry}>
            {gt`Try again`}
          </Button>
        ) : null
      }
    >
      {kind === "missing"
        ? gt`This folder or file does not exist.`
        : kind === "unavailable"
          ? root === "downloads"
            ? gt`The Downloads folder cannot be used: it is not a folder, or it is a link to the home folder or the Lazurio Folder. An agent can fix it on request.`
            : gt`The Documents folder cannot be used: it is not a folder, or it is a link to the home folder or the Lazurio Folder. An agent can fix it on request.`
          : gt`The folder could not be read.`}
    </Notice>
  );
}
