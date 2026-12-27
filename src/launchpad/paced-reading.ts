/** How long a folder rests between two readings while files still come. */
export const readingRestMs = 2_000;

/** Reads a folder again as files are stored in it: at once after the first
 * one and after the last one, and in between one reading at a time, at most
 * one in `readingRestMs`. The server reads the whole folder every time, so a
 * reading after each of n files is n² entries. A file stored during a rest is
 * always followed by a reading, also when nobody says that it was the last. */
export function pacedReading(
  options: Readonly<{
    read: () => void;
    /** Whether the folder is still being read. */
    reading: () => boolean;
  }>,
): (more: boolean) => void {
  let due = false;
  let rest: ReturnType<typeof setTimeout> | null = null;
  const read = () => {
    due = false;
    if (rest !== null) clearTimeout(rest);
    rest = setTimeout(rested, readingRestMs);
    options.read();
  };
  const rested = () => {
    rest = null;
    if (!due) return;
    if (options.reading()) rest = setTimeout(rested, readingRestMs);
    else read();
  };
  return (more) => {
    due = true;
    if (!more || rest === null) read();
  };
}
