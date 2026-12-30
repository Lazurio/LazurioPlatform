import {
  createECDH,
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
} from "node:crypto";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { crc32 } from "node:zlib";
import { writeDurableFile } from "../../update/durable-file";
import {
  browserExtensionFiles,
  browserExtensionWorker,
  browserExtensionWorkerOf,
} from "./extension";

/** The Lazurio extension as the ordinary Chrome takes it (F38's addendum of
 * 2026-12-29): that build ignores `--load-extension` and installs only a
 * signed package (CRX3) that a managed policy names. Machines writes the
 * policy (`ExtensionSettings`: force-installed, this id, this address,
 * `override_update_url`); the Platform packs the extension beside the profile
 * and says in `update.xml` which version is there. Both are local files, so no
 * version of the extension ever comes from the internet. */

/** The key is public on purpose. Chrome names a packaged extension by its
 * key, so the key only keeps the id the policy names the same everywhere. It
 * grants nothing: whoever may write into this directory already runs as the
 * Environment's operator and drives the whole browser over DevTools. Derived
 * from a fixed text, so the repository holds no key file. */
const keyText = "Lazurio Environment browser extension";

function packageKey() {
  const curve = createECDH("prime256v1");
  curve.setPrivateKey(createHash("sha256").update(keyText).digest());
  // 0x04, then the point's two coordinates of 32 bytes.
  const point = curve.getPublicKey();
  const text = (bytes: Buffer) => bytes.toString("base64url");
  const key = createPrivateKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      d: text(curve.getPrivateKey()),
      x: text(point.subarray(1, 33)),
      y: text(point.subarray(33)),
    },
  });
  return {
    key,
    public: createPublicKey(key).export({ type: "spki", format: "der" }),
  };
}

const u16 = (value: number) => {
  const bytes = Buffer.alloc(2);
  bytes.writeUInt16LE(value);
  return bytes;
};
const u32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value >>> 0);
  return bytes;
};

/** A ZIP archive of text files, stored without compression and dated 1980,
 * the format's first day. */
function zip(files: Readonly<Record<string, string>>): Buffer {
  const entries: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [file, text] of Object.entries(files)) {
    const name = Buffer.from(file);
    const data = Buffer.from(text);
    const common = Buffer.concat([
      u16(20), // version needed
      u16(0x0800), // UTF-8 names
      u16(0), // stored
      u16(0),
      u16(0x21), // 1980-01-01
      u32(crc32(data)),
      u32(data.length),
      u32(data.length),
      u16(name.length),
      u16(0),
    ]);
    const entry = Buffer.concat([u32(0x04034b50), common, name, data]);
    directory.push(
      Buffer.concat([
        u32(0x02014b50),
        u16(20),
        common,
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(offset),
        name,
      ]),
    );
    entries.push(entry);
    offset += entry.length;
  }
  const listed = Buffer.concat(directory);
  return Buffer.concat([
    ...entries,
    listed,
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(directory.length),
    u16(directory.length),
    u32(listed.length),
    u32(offset),
    u16(0),
  ]);
}

/** One length-delimited field of a protocol buffer. */
function field(number: number, data: Buffer): Buffer {
  const varint = (value: number) => {
    const bytes: number[] = [];
    for (let rest = value; ; rest >>>= 7) {
      if (rest < 128) return Buffer.from([...bytes, rest]);
      bytes.push((rest & 127) | 128);
    }
  };
  return Buffer.concat([varint((number << 3) | 2), varint(data.length), data]);
}

/** Chromium's `components/crx_file/crx3.proto`: the header carries the public
 * key with an ECDSA proof (field 3) and the id's 16 bytes (field 10000); the
 * proof signs the id and the whole archive. */
function crx3(archive: Buffer): Buffer {
  const { key, public: publicKey } = packageKey();
  const signed = field(1, idBytes(publicKey));
  const proof = sign(
    "sha256",
    Buffer.concat([
      Buffer.from("CRX3 SignedData\0"),
      u32(signed.length),
      signed,
      archive,
    ]),
    key,
  );
  const header = Buffer.concat([
    field(3, Buffer.concat([field(1, publicKey), field(2, proof)])),
    field(10000, signed),
  ]);
  return Buffer.concat([
    Buffer.from("Cr24"),
    u32(3),
    u32(header.length),
    header,
    archive,
  ]);
}

const idBytes = (publicKey: Buffer) =>
  createHash("sha256").update(publicKey).digest().subarray(0, 16);

/** The id Chrome gives the packaged extension, the one Machines' policy
 * names: the first 32 hexadecimal digits of the key's SHA-256 as `a`–`p`. */
export const packagedExtensionId = [
  ...idBytes(packageKey().public).toString("hex"),
]
  .map((digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)))
  .join("");

/** Chrome looks for a new version of an extension only every few hours. A
 * release that changes it restarts the browser, and the extension then asks at
 * once and takes the new version (measured: 1 to 3 s after the restart). */
const background = `${browserExtensionFiles[browserExtensionWorker]}
// Lazurio (decision F38): the version the Platform packed for this start.
chrome.runtime.onUpdateAvailable.addListener(() => chrome.runtime.reload());
chrome.runtime.onStartup.addListener(() => {
  chrome.runtime.requestUpdateCheck().catch(() => {});
});
`;

const worker = browserExtensionWorkerOf(background).file;

function packagedFiles(version: string): Readonly<Record<string, string>> {
  const {
    "manifest.json": manifest,
    [browserExtensionWorker]: _unpacked,
    ...scripts
  } = browserExtensionFiles;
  return {
    "manifest.json": `${JSON.stringify(
      {
        ...(JSON.parse(manifest as string) as object),
        version,
        background: { service_worker: worker },
      },
      null,
      2,
    )}\n`,
    [worker]: background,
    ...scripts,
  };
}

/** What the package holds, whatever its version. */
export const packagedExtensionDigest = createHash("sha256")
  .update(JSON.stringify(packagedFiles("0")))
  .digest("hex")
  .slice(0, 16);

/** Chrome takes only a higher version, also when a release goes back to an
 * earlier extension, so the version is the time it was packed: the day since
 * 1970 and the two-second step of that day, each within Chrome's 65535. When
 * that is not above the package before, in the same step or after the clock
 * went back, it is the next number after that one. */
export function packagedExtensionVersion(
  now: Date,
  before: string | null,
): string {
  const seconds = Math.floor(now.getTime() / 1000);
  const number = (day: number, step: number) => day * 65_536 + step;
  const [, day, step] = /^1\.(\d+)\.(\d+)$/.exec(before ?? "") ?? [];
  const version = Math.max(
    number(Math.floor(seconds / 86_400), Math.floor((seconds % 86_400) / 2)),
    day === undefined ? 0 : number(Number(day), Number(step)) + 1,
  );
  return `1.${Math.floor(version / 65_536)}.${version % 65_536}`;
}

export const packagedExtensionDirectory = (home: string) =>
  join(home, ".local", "share", "lazurio-browser", "extension-package");

const updatesFile = "update.xml";
const updatesPath = (home: string) =>
  join(packagedExtensionDirectory(home), updatesFile);

/** The version of the package next to the profile, or null. */
export const writtenPackageVersion = async (home: string) =>
  / version='([0-9.]+)' \/>/.exec(
    await readFile(updatesPath(home), "utf8").catch(() => ""),
  )?.[1] ?? null;

/** What the ordinary Chrome needs in its managed policy to run the extension,
 * a file of its own next to the one with the blocked pages
 * (`ordinaryChromePolicyPath`). Machines writes it; `lazurio browser build`
 * asks for each member of it (measured on 159, #978):
 * - `ExtensionSettings` installs the package and takes its new versions, also
 *   an earlier content under a higher version. `ExtensionInstallForcelist`
 *   only installs it once;
 * - `ChromeVariations: 1` keeps Google's experiments off, all but critical
 *   fixes, so Chrome changes with its version only;
 * - `DeveloperToolsAvailability: 1` lets DevTools reach an extension that a
 *   policy installed, as everywhere else: doctor asks its worker;
 * - `CommandLineFlagSecurityWarningsEnabled: false` keeps away the bar that
 *   the flag of the Environment's local entry otherwise brings. */
export const packagedExtensionPolicyPath =
  "/etc/opt/chrome/policies/managed/lazurio-environment-browser-extension.json";
export const packagedExtensionPolicy = (home: string) =>
  Object.freeze({
    ExtensionSettings: {
      [packagedExtensionId]: {
        installation_mode: "force_installed",
        update_url: pathToFileURL(updatesPath(home)).href,
        override_update_url: true,
      },
    },
    ChromeVariations: 1,
    DeveloperToolsAvailability: 1,
    CommandLineFlagSecurityWarningsEnabled: false,
  });

/** Whether a policy file's text asks for all of `packagedExtensionPolicy`; it
 * may name other extensions and other policies too. */
export function holdsPackagedExtension(text: string, home: string): boolean {
  let policy: Record<string, unknown> | null;
  try {
    policy = JSON.parse(text);
  } catch {
    return false;
  }
  const { ExtensionSettings: wanted, ...others } =
    packagedExtensionPolicy(home);
  const settings = policy?.ExtensionSettings as
    | Record<string, unknown>
    | null
    | undefined;
  return (
    isDeepStrictEqual(
      settings?.[packagedExtensionId],
      wanted[packagedExtensionId],
    ) &&
    Object.entries(others).every(([name, value]) => policy?.[name] === value)
  );
}

const packageName = /^lazurio-[0-9.]+\.crx$/;

/** Packs the extension when what it holds changed: the package under its
 * version's own name, then `update.xml`, which names it, then the earlier
 * package goes. True when it was packed. */
export async function writePackagedExtension(
  home: string,
  now = new Date(),
): Promise<boolean> {
  const directory = packagedExtensionDirectory(home);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const packages = async () =>
    (await readdir(directory)).filter((name) => packageName.test(name));
  const updates = await readFile(join(directory, updatesFile), "utf8").catch(
    () => "",
  );
  const mark = `<!-- ${packagedExtensionDigest} -->`;
  if (
    updates.includes(mark) &&
    (await packages()).some((name) => updates.includes(`/${name}'`))
  )
    return false;
  const version = packagedExtensionVersion(
    now,
    await writtenPackageVersion(home),
  );
  const name = `lazurio-${version}.crx`;
  await writeDurableFile(directory, name, crx3(zip(packagedFiles(version))));
  await writeDurableFile(
    directory,
    updatesFile,
    Buffer.from(
      `<?xml version='1.0' encoding='UTF-8'?>
${mark}
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='${packagedExtensionId}'>
    <updatecheck codebase='${pathToFileURL(join(directory, name)).href}' version='${version}' />
  </app>
</gupdate>
`,
    ),
  );
  for (const earlier of await packages())
    if (earlier !== name) await rm(join(directory, earlier), { force: true });
  return true;
}
