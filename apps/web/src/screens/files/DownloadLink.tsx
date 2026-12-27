import { useAtomRefresh } from "@effect/atom-react";
import type { ComponentProps } from "react";
import { folderAtom } from "./filesAtoms";

/** A download, which the browser takes over: whatever the Launchpad answers,
 * the frame stays on its screen. The place it stands on (`at`) is read again
 * with it, so what is gone leaves the screen and an ended sign-in is said at
 * once. */
export function DownloadLink({
  at,
  href,
  onClick,
  ...props
}: Omit<ComponentProps<"a">, "download"> &
  Readonly<{ at: string; href: string }>) {
  const read = useAtomRefresh(folderAtom(at));
  return (
    <a
      {...props}
      href={href}
      download
      onClick={(event) => {
        onClick?.(event);
        read();
      }}
    />
  );
}
