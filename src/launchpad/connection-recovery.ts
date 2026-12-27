// The page's own first reads that a dropped connection failed (#1610): asked
// again once the Launchpad answers its status poll, the browser is online or
// the tab is shown again, never by a timer of their own. Each is asked only
// while it is missing, and never twice at once.

export type MissingRead = Readonly<{
  missing(): boolean;
  read(): Promise<unknown>;
}>;

export function createConnectionRecovery(
  reads: readonly MissingRead[],
): () => void {
  const running = new Set<MissingRead>();
  return () => {
    for (const item of reads) {
      if (running.has(item) || !item.missing()) continue;
      running.add(item);
      void item
        .read()
        .catch(() => undefined)
        .finally(() => running.delete(item));
    }
  };
}
