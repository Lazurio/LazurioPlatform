import type { KeyboardEvent } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "~/components/ui/input-group";
import { composing } from "~/host/keys";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";

/** A search over what the page shows, filtering as it is typed. Escape
 * empties it; only an empty one leaves the key to Chat. */
export function SearchField({
  label,
  value,
  onChange,
  onEnter,
  className,
}: Readonly<{
  /** What it searches; said in the empty field too. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** What Enter does, such as to go to what was found. */
  onEnter?: () => void;
  className?: string | undefined;
}>) {
  const onKeyDown = (event: KeyboardEvent) => {
    if (composing(event.nativeEvent)) return;
    if (event.key === "Enter" && onEnter) {
      event.preventDefault();
      onEnter();
    } else if (event.key === "Escape" && value !== "") {
      event.preventDefault();
      onChange("");
    }
  };
  return (
    <InputGroup
      variant="ghost"
      className={cn(
        "h-9.5 min-w-0 rounded-[0.6875rem] bg-muted text-sm hover:bg-muted has-[input:focus-visible,textarea:focus-visible]:bg-muted pointer-coarse:h-11 pointer-coarse:text-base **:[input]:h-full",
        className,
      )}
    >
      <InputGroupAddon>
        <Icon name="search" />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        value={value}
        onValueChange={onChange}
        onKeyDown={onKeyDown}
        placeholder={label}
        aria-label={label}
      />
    </InputGroup>
  );
}
