import { Database } from "bun:sqlite";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { inspectOwnedDirectory } from "../folder/owned-directory";
import { parseUniqueJson } from "../providers/unique-json";
import { isRecorded, parseLinkList, type RecordedLink } from "./links";
import { chatT3Home } from "./settings";

// peerLinks.list probes every peer and can update labels. Read one row of
// the running Chat instead (T3 migrations 070/071). Never open the secret
// store or start a session. A missing WAL, sidecar or schema fails closed.
export async function activeT3Link(
  home: string,
  origin: string,
  recorded: RecordedLink,
) {
  const dir = join(home, chatT3Home, "userdata");
  const path = join(dir, "statev2.sqlite");
  await inspectOwnedDirectory(join(home, chatT3Home));
  await inspectOwnedDirectory(dir);
  for (const suffix of ["", "-wal", "-shm"]) {
    const file = await lstat(path + suffix);
    if (
      !file.isFile() ||
      file.nlink !== 1 ||
      file.uid !== process.getuid?.() ||
      (file.mode & 0o022) !== 0
    )
      return null;
  }
  const db = new Database(path, { readonly: true });
  try {
    db.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF");
    const rows = db
      .query<{ urls: string; linkedAt: string; expiresAt: string }, [string]>(
        `SELECT urls_json AS urls, linked_at AS linkedAt, expires_at AS expiresAt
     FROM peer_environment_links WHERE environment_id=? AND fenced=1
     AND last_error IS NULL LIMIT 2`,
      )
      .all(recorded.peerEnvironmentId);
    const item = rows[0];
    if (!item || rows.length !== 1) return null;
    const link = parseLinkList({
      links: [
        {
          ...item,
          environmentId: recorded.peerEnvironmentId,
          urls: parseUniqueJson(item.urls),
          lastError: null,
        },
      ],
    })?.[0];
    const now = Date.now();
    return link &&
      isRecorded(link, recorded) &&
      link.urls.includes(origin) &&
      link.linkedAt <= now &&
      link.expiresAt >= Date.parse(recorded.expiresAt) &&
      link.expiresAt > now
      ? link.expiresAt
      : null;
  } finally {
    db.close();
  }
}
