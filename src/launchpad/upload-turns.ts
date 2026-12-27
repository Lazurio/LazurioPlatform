/** At most this many uploads at once. Over HTTP/1.1 a browser opens six
 * connections to one server, and the page needs some of them itself. */
export const uploadsAtOnce = 4;
/** Uploads share the line only while they are this small together. A larger
 * file goes alone, as fast as the line allows, and a broken connection costs
 * no more than this or that one file. */
export const uploadBytesAtOnce = 4 * 1024 * 1024;

type Turn = Readonly<{ file: Readonly<{ name: string; size: number }> }>;

/** Two names one folder may not tell apart: the server keeps names in NFC,
 * and some filesystems ignore case. */
const nameKey = ({ file }: Turn) => file.name.normalize("NFC").toLowerCase();

/** The upload to begin now beside those under way, or none until one of them
 * ends. They begin in the order they were chosen, except that a file waits
 * for another one of its name: the server numbers equal names as they come,
 * so the first one chosen keeps the plain name. */
export function nextUpload<T extends Turn>(
  queued: Iterable<T>,
  underWay: readonly Turn[],
): T | undefined {
  if (underWay.length >= uploadsAtOnce) return undefined;
  const bytes = underWay.reduce((sum, { file }) => sum + file.size, 0);
  for (const each of queued) {
    if (underWay.length > 0 && bytes + each.file.size > uploadBytesAtOnce)
      return undefined;
    const name = nameKey(each);
    if (!underWay.some((other) => nameKey(other) === name)) return each;
  }
  return undefined;
}
