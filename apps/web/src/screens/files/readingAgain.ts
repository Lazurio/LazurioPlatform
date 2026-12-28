import { appAtomRegistry } from "~/rpc/atomRegistry";
import { folderAtom } from "./filesAtoms";

/** The seconds between readings, about five minutes in all. */
const waits = [2, 4, 8, 16, 30, 60, 60, 60, 60];

/** Reads a folder again whose reading failed, until it is told to stop: at
 * once when the browser is back online, else ever less often, since nobody
 * says when the Launchpad answers again. After the last wait and in a hidden
 * window it rests; the person's return, which reads the folder too
 * (`launchpadAtom`), starts the waits anew. */
export function keepReading(at: string): () => void {
  const folder = folderAtom(at);
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const readIfIdle = () => {
    // A reading under way is not cut short: the line may only be slow.
    if (!document.hidden && !appAtomRegistry.get(folder).waiting)
      appAtomRegistry.refresh(folder);
  };
  const wait = () => {
    clearTimeout(timer);
    const seconds = waits[tries];
    if (seconds === undefined || document.hidden) return;
    timer = setTimeout(() => {
      tries += 1;
      readIfIdle();
      wait();
    }, seconds * 1000);
  };
  const again = () => {
    tries = 0;
    wait();
  };
  const online = () => {
    readIfIdle();
    again();
  };
  window.addEventListener("online", online);
  document.addEventListener("visibilitychange", again);
  wait();
  return () => {
    clearTimeout(timer);
    window.removeEventListener("online", online);
    document.removeEventListener("visibilitychange", again);
  };
}
