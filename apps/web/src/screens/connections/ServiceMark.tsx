import type { CatalogIcon } from "@lazurio/platform/integrations/catalog-schema";
import { monogram } from "@lazurio/platform/launchpad/integrations-view";
import { Icon } from "~/icons/Icon";
import type { IconName } from "~/icons/paths";
import { cn } from "~/lib/utils";
import type { Entry } from "./connectionsView";

// Composio's own mark is not Lazurio's to draw (the Launchpad's scene of it,
// src/launchpad/composio-scene.ts), so it has the icon of a connection.
const ownIcons: Readonly<Partial<Record<Entry["kind"], IconName>>> = {
  server: "server",
  composio: "link",
};

/** The mark of a service: its own from the catalog on a light tile, as the
 * brands draw them, else an icon or its first letter. */
export function ServiceMark({
  entry,
  className,
}: Readonly<{
  entry: Pick<Entry, "kind" | "name"> &
    Readonly<{ icon?: CatalogIcon | null | undefined }>;
  className?: string;
}>) {
  const icon = entry.icon ?? null;
  const own = ownIcons[entry.kind];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-7.5 shrink-0 place-items-center rounded-lg ring-1 ring-foreground/10 ring-inset",
        icon === null ? "bg-muted font-semibold text-sm" : "bg-white",
        className,
      )}
    >
      {icon !== null ? (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4.25">
          <path d={icon.path} fill={`#${icon.hex}`} />
        </svg>
      ) : own !== undefined ? (
        <Icon name={own} className="size-4.25" />
      ) : (
        monogram(entry.name)
      )}
    </span>
  );
}
