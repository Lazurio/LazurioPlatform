import type { StepName } from "@lazurio/platform/shell/screen-protocol";
import type { ComponentType } from "react";

/** The step page of each screen that has one (`OwnTab`). */
export const steps: Readonly<
  Record<StepName, () => Promise<{ default: ComponentType }>>
> = {
  connections: () => import("./connections/step/ConnectionsStep"),
  settings: () => import("./settings/step/SettingsStep"),
};
