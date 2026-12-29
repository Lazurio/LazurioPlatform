import type { FolderProfile } from "./profile";

// Translate the execution process's OS, not a client-provided platform label.
export function executionOs(platform: NodeJS.Platform): FolderProfile["os"] {
  if (platform !== "linux") throw new Error("Unsupported execution OS");
  return platform;
}
