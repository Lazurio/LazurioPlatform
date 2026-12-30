import type { ComponentProps } from "react";
import { navigate } from "./host";

/** A link to another place of the screen: Chat goes there and changes its
 * address. `page` is where a new tab shows the same thing. */
export function PlaceLink({
  at,
  page,
  onClick,
  ...props
}: Omit<ComponentProps<"a">, "href"> & Readonly<{ at: string; page: string }>) {
  return (
    <a
      {...props}
      href={page}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        navigate(at);
      }}
    />
  );
}
