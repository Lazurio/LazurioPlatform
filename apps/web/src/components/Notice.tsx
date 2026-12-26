import type { ReactNode } from "react";
import { Empty, EmptyDescription, EmptyHeader } from "~/components/ui/empty";

/** Why a page has nothing to show, and what can be done about it. */
export function Notice({
  children,
  action,
}: Readonly<{ children: ReactNode; action?: ReactNode }>) {
  return (
    <Empty size="compact">
      <EmptyHeader>
        <EmptyDescription role="status">{children}</EmptyDescription>
      </EmptyHeader>
      {action}
    </Empty>
  );
}
