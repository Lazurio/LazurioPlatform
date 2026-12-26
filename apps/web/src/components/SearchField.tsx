import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "~/components/ui/input-group";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";

/** A search over what the page shows, filtering as it is typed. */
export function SearchField({
  label,
  value,
  onChange,
  className,
}: Readonly<{
  /** What it searches; said in the empty field too. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}>) {
  return (
    <InputGroup className={cn("min-w-0", className)}>
      <InputGroupAddon>
        <Icon name="search" />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        value={value}
        onValueChange={onChange}
        placeholder={label}
        aria-label={label}
      />
    </InputGroup>
  );
}
