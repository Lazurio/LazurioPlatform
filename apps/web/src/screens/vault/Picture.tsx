import { useLocale } from "gt-react";
import { useEffect, useState } from "react";

type Load = () => Promise<Readonly<{ default: string }>>;

/** Bitwarden's own screens in the person's language, with the place to fill
 * in ringed; the Launchpad's page of the vault shows the same files. */
const pictures = {
  signup: {
    cs: () =>
      import("@lazurio/platform/launchpad/images/bitwarden-signup-cs.webp"),
    en: () =>
      import("@lazurio/platform/launchpad/images/bitwarden-signup-en.webp"),
    height: 448,
  },
  "api-key": {
    cs: () =>
      import("@lazurio/platform/launchpad/images/bitwarden-api-key-cs.webp"),
    en: () =>
      import("@lazurio/platform/launchpad/images/bitwarden-api-key-en.webp"),
    height: 277,
  },
  server: {
    cs: () =>
      import("@lazurio/platform/launchpad/images/bitwarden-server-cs.webp"),
    en: () =>
      import("@lazurio/platform/launchpad/images/bitwarden-server-en.webp"),
    height: 423,
  },
  email: {
    cs: () =>
      import("@lazurio/platform/launchpad/images/bitwarden-email-cs.webp"),
    en: () =>
      import("@lazurio/platform/launchpad/images/bitwarden-email-en.webp"),
    height: 397,
  },
} as const satisfies Record<
  string,
  Readonly<{ cs: Load; en: Load; height: number }>
>;

export function Picture({
  name,
  alt,
}: Readonly<{ name: keyof typeof pictures; alt: string }>) {
  const language = useLocale() === "cs" ? "cs" : "en";
  const [source, setSource] = useState<string>();
  useEffect(() => {
    let over = false;
    // Without it the words beside it still say what to do.
    pictures[name][language]().then(
      ({ default: loaded }) => {
        if (!over) setSource(loaded);
      },
      () => undefined,
    );
    return () => {
      over = true;
    };
  }, [name, language]);
  return (
    <img
      src={source}
      alt={alt}
      width={380}
      height={pictures[name].height}
      className="h-auto w-full max-w-95 rounded-xl border"
    />
  );
}
