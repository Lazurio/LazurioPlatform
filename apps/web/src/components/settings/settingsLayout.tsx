import {
  type ComponentPropsWithoutRef,
  type ComponentPropsWithRef,
  type ReactNode,
  useId,
} from "react";
import { cn } from "../../lib/utils";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { SettingsGroup } from "./SettingsGroup";

// T3 Code's settings page, its sections and rows as Chat draws them
// (upstream.json says what is left out), so that Lazurio's sections stand
// among T3's in one dialog.

export function SettingsSection({
  title,
  headerAction,
  description,
  children,
  className,
  ...sectionProps
}: Omit<ComponentPropsWithoutRef<"section">, "title"> & {
  title: ReactNode;
  headerAction?: ReactNode;
  /** A line under the title on what the section is for, when its rows don't say. */
  description?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      {...sectionProps}
      className={cn("space-y-3 phone:space-y-2", className)}
    >
      <div className="flex min-h-7 flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3.5 phone:min-h-5 phone:px-4.5">
        <div className="flex min-w-0 items-center gap-1">
          <h2
            id={titleId}
            className="flex min-h-7 items-center gap-2 text-base font-bold text-foreground phone:min-h-5 phone:text-sm phone:font-medium phone:text-muted-foreground"
          >
            {title}
          </h2>
        </div>
        {headerAction ? (
          <div className="flex min-h-7 min-w-7 items-center justify-end">
            {headerAction}
          </div>
        ) : null}
        {description ? (
          <p className="w-full text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <SettingsGroup className="phone:rounded-tile phone:not-dark:bg-sidebar!">
        {children}
      </SettingsGroup>
    </section>
  );
}

export function SettingsRow({
  title,
  description,
  status,
  control,
  children,
  className,
  ...rowProps
}: Omit<ComponentPropsWithoutRef<"div">, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  status?: ReactNode;
  control?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      {...rowProps}
      data-slot="settings-row"
      className={cn(
        "group/settings-row @container/settings-row rounded-xl px-4 aria-disabled:opacity-64 aria-disabled:[&_*]:text-muted-foreground phone:px-4.5",
        children ? "pt-3.5 pb-1" : "py-3.5 phone:py-3",
        className,
      )}
    >
      <div className="flex flex-col gap-3 @min-[32rem]/settings-row:grid @min-[32rem]/settings-row:grid-cols-[minmax(0,1fr)_auto] @min-[32rem]/settings-row:items-center @min-[32rem]/settings-row:gap-8">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-h-5 items-center gap-1.5">
            <h3 className="wrap-anywhere min-w-0 text-row font-medium text-foreground phone:text-base phone:font-normal">
              {title}
            </h3>
          </div>
          {description ? (
            <p className="wrap-anywhere max-w-2xl text-pretty text-xs leading-normal text-muted-foreground phone:text-sm">
              {description}
            </p>
          ) : null}
          {status ? (
            <div className="pt-0.5 text-xs text-muted-foreground">{status}</div>
          ) : null}
        </div>
        {control ? (
          <div className="flex w-full min-w-0 shrink-0 items-center gap-2 @min-[32rem]/settings-row:w-auto @min-[32rem]/settings-row:justify-end @min-[32rem]/settings-row:[&_[data-slot=select-trigger]]:min-w-40">
            {control}
          </div>
        ) : null}
      </div>
      {children}
    </div>
  );
}

export function SettingsPageContainer({
  banner,
  children,
  ...props
}: ComponentPropsWithRef<"div"> & { banner?: ReactNode }) {
  return (
    <div
      {...props}
      className="topbar-scroll-fade scrollbar-gutter-both h-full overflow-y-auto outline-none phone:[scrollbar-gutter:auto]"
      data-settings-page-scroll
    >
      <WorkspacePageContainer className="gap-8 phone:px-4.25">
        {banner}
        {children}
      </WorkspacePageContainer>
    </div>
  );
}
