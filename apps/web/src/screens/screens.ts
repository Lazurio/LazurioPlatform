import {
  ownPage,
  type ScreenName,
} from "@lazurio/platform/shell/screen-protocol";
import type { ComponentType } from "react";

/** Each screen: its code, loaded when it is the one asked for, and the
 * Launchpad's own page for it, where a tab opened on the screen alone goes
 * (the link of a screen that did not load, after a sign-in), or its page of
 * Chat (`chat`). */
export const screens: Readonly<
  Record<
    ScreenName,
    Readonly<{
      load: () => Promise<{ default: ComponentType }>;
      page: string;
      chat?: string;
    }>
  >
> = {
  files: { load: () => import("./files/FilesScreen"), page: ownPage("/files") },
  apps: {
    load: () => import("./apps/AppsScreen"),
    page: "/",
    chat: "/lazurio/apps",
  },
  connections: {
    load: () => import("./connections/ConnectionsScreen"),
    page: ownPage("/integrations"),
  },
  settings: {
    load: () => import("./settings/SettingsScreen"),
    page: ownPage("/settings"),
  },
};
