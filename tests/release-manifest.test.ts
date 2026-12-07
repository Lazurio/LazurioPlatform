import { expect, test } from "bun:test";
import { minimumUpdaterVersion } from "../scripts/release-manifest";
import { isProductVersion } from "../src/update/identity";
import { compareVersions } from "../src/update/version";

// The minimum an installed client must have to apply a published release:
// v0.1.8, the first release without program rollback. An older updater writes
// the rollback state the retired remove-rollback migration used to clear, so
// it reports `reinstall-required` instead; a prerelease orders below its final
// version, so v0.1.8's release candidates are refused as well.
test("the published minimum updater version admits every release without rollback and refuses every one with it", () => {
  expect(isProductVersion(minimumUpdaterVersion)).toBe(true);
  for (const released of ["0.1.8", "0.1.9", "0.1.27", "1.0.0-rc.1"])
    expect(
      compareVersions(released, minimumUpdaterVersion),
    ).toBeGreaterThanOrEqual(0);
  for (const released of ["0.1.0-rc.1", "0.1.0", "0.1.7", "0.1.8-rc.2"])
    expect(compareVersions(released, minimumUpdaterVersion)).toBeLessThan(0);
});
