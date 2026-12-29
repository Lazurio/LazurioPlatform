import { useGT } from "gt-react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Icon } from "~/icons/Icon";

/** A step a screen never takes itself, for it stands in a frame: a sign-in,
 * a consent, a key or a password, a payment, a removal. Its step page
 * (`stepUrl`, `StepPage`) takes it in a tab of its own, where the browser
 * shows whose it is; the screen reads its data again when the person comes
 * back (`launchpadAtom`). */
export function OwnTab({
  href,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "render" | "children"> &
  Readonly<{ href: string; children: ReactNode }>) {
  const gt = useGT();
  return (
    <Button
      variant="outline"
      {...props}
      render={
        <a href={href} target="_blank" rel="noopener">
          <Icon name="external" />
          {children}
          <span className="sr-only">{gt`(opens in a new tab)`}</span>
        </a>
      }
    />
  );
}
