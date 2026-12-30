// The number of a Lazurio Chat release. Up to 1.0.0 it is the T3 Code it comes
// from and a count of its own (`0.1.18-lazurio.5`), from 1.0.0 on a number of
// its own (`1.0.0`). A plain number below 1.0.0 is upstream's T3 Code; from
// 1.0.0 on the number alone does not tell the two apart, and an Environment
// runs Lazurio's.

const number = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-lazurio\.(\d{1,6}))?$/;

/** The parts of a Lazurio Chat release, from the one that decides first; null
 * for any other version: upstream's, a preview or one that cannot be read. */
export function chatRelease(version: string): readonly number[] | null {
  const [, major, minor, patch, count] = number.exec(version) ?? [];
  if (major === undefined || (count === undefined && Number(major) < 1))
    return null;
  return [major, minor, patch, count ?? 0].map(Number);
}
