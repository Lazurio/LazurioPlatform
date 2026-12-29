import {
  type AiSignIn,
  type AiSignInController,
  createAiSignIn,
  createReadingOrder,
  idleAiSignIn,
  takeAiReading,
} from "@lazurio/platform/launchpad/ai-sign-in";
import type { AiFact } from "@lazurio/platform/launchpad/first-run";
import { type AiReading, parseAiAnswer } from "@lazurio/platform/tools/ai";
import { useEffect, useState } from "react";
import { sayChanged } from "~/host/launchpad";
import { ask } from "../readings";

type Known = Readonly<{
  signIn: AiSignIn;
  /** The AI as it was read last; null before it was. */
  reading: AiReading | null;
  /** Whether it is being read now. */
  checking: boolean;
}>;

/** What the Launchpad last read of the AI, as its first steps say it. */
export const aiFact = ({
  reading,
  checking,
}: Pick<Known, "reading" | "checking">): AiFact =>
  reading !== null ? reading.state : checking ? "loading" : "unknown";

/** The Launchpad's own sign-in of ChatGPT and Claude (`ai-sign-in.ts`), held
 * by the step page: it starts, follows and ends it, and reads the AI anew
 * once it is over. */
export function useAiSignIn(): Known &
  Readonly<{ controller: AiSignInController; check: () => void }> {
  const [known, setKnown] = useState<Known>({
    signIn: idleAiSignIn,
    reading: null,
    checking: true,
  });
  const [{ controller, read }] = useState(() => {
    const order = createReadingOrder();
    const controller: AiSignInController = createAiSignIn({
      post: (path, body) => ask(path, { body }),
      // The page shows the view itself, in its place.
      showView: () => {},
      changed: () =>
        setKnown((last) => ({ ...last, signIn: controller.state() })),
      readAi: () => void read(true),
    });
    let reads = 0;
    const read = async (fresh: boolean) => {
      const mine = ++reads;
      const asked = {
        reading: order.ask(fresh),
        since: fresh ? controller.mark() : null,
      };
      setKnown((last) => ({ ...last, checking: true }));
      const { ok, value } = await ask(fresh ? "/api/ai?fresh=1" : "/api/ai", {
        signal: AbortSignal.timeout(30_000),
      }).catch(() => ({ ok: false, value: null }));
      const reading = ok ? parseAiAnswer(value) : null;
      const shown = takeAiReading(order, controller, asked, reading);
      if (fresh) sayChanged();
      setKnown((last) => ({
        ...last,
        reading: shown ? reading : last.reading,
        checking: mine === reads ? false : last.checking,
      }));
    };
    return { controller, read };
  });
  useEffect(() => {
    void read(false);
    return () => controller.stop();
  }, [controller, read]);
  return { ...known, controller, check: () => void read(true) };
}
