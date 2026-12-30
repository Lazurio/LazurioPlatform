import { useGT } from "gt-react";
import { type ReactNode, useId, useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";

/** A field of a vault's step. What is typed stays in the input alone: no
 * state, no attribute and no storage of the page has it, and the form reads
 * it once, as it sends it (`typed`). A secret one is masked until the person
 * asks to see it. */
export function SecretField({
  name,
  label,
  secret,
  autoComplete,
  maxLength,
  placeholder,
}: Readonly<{
  name: string;
  label: ReactNode;
  secret: boolean;
  autoComplete: "off" | "new-password";
  maxLength: number;
  placeholder?: string;
}>) {
  const gt = useGT();
  const id = useId();
  const [seen, setSeen] = useState(false);
  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className="wrap-anywhere">
        {label}
      </Label>
      <div className="flex items-center gap-1.5">
        <Input
          nativeInput
          font="mono"
          id={id}
          name={name}
          type={secret && !seen ? "password" : "text"}
          autoComplete={autoComplete}
          autoCapitalize="off"
          spellCheck={false}
          maxLength={maxLength}
          placeholder={placeholder}
        />
        {secret ? (
          <Button
            variant="ghost"
            aria-pressed={seen}
            aria-controls={id}
            onClick={() => setSeen(!seen)}
          >
            {seen ? gt`Hide` : gt`Show`}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** What is typed in the form's fields of these names, exactly so. */
export const typed = (
  form: HTMLFormElement,
  names: readonly string[],
): readonly string[] =>
  names.map((name) => {
    const field = form.elements.namedItem(name);
    return field instanceof HTMLInputElement ? field.value : "";
  });
