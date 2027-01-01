import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { chmod, link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type SigningKeys, signingKeys } from "mogh_auth_client";

// The Environment's second key (root decision 0239, amendment of 2026-12-31):
// Komodo knows the Environment by it, once an Organization Admin named its
// public part. Made here and never copied out, printed or replaced. The first
// key, for the SSH way there, is the Environment's one SSH key
// (../ssh-access/source-key.ts).

export const applicationsKeyFile = (home: string) =>
  join(home, ".config", "lazurio", "applications-ed25519.pem");

/** Makes the key where none is and answers its public part, as `openssl pkey
 * -pubout` writes it, on one line. */
export async function ensureApplicationsKey(home: string): Promise<string> {
  const path = applicationsKeyFile(home);
  const present = await readFile(path, "utf8").catch((error) => {
    if (error?.code === "ENOENT") return null;
    throw error;
  });
  if (present !== null) return publicPart(present);
  const { privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const pending = `${path}.${process.pid}`;
  try {
    await writeFile(pending, pem, { flag: "wx", mode: 0o600 });
    await chmod(pending, 0o600);
    // Whole or not at all, and never over a key another command just made.
    await link(pending, path).catch((error) => {
      if (error?.code !== "EEXIST") throw error;
    });
  } finally {
    await rm(pending, { force: true });
  }
  return publicPart(await readFile(path, "utf8"));
}

const publicPart = (pem: string) =>
  createPublicKey(pem)
    .export({ type: "spki", format: "der" })
    .toString("base64");

/** The key to sign with, or null where `lazurio app key` made none yet. */
export async function applicationsKeys(
  home: string,
): Promise<SigningKeys | null> {
  try {
    return await signingKeys(
      await readFile(applicationsKeyFile(home), "utf8"),
      {
        inline: true,
      },
    );
  } catch (error) {
    if ((error as { code?: unknown })?.code === "ENOENT") return null;
    throw error;
  }
}
