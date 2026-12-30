import type { ComponentProps } from "react";
import { chatAddress } from "~/host/host";
import { PlaceLink } from "~/host/PlaceLink";

/** A link to another place of Apps. A tab of its own shows it in Chat. */
export const AppsLink = (
  props: Omit<ComponentProps<typeof PlaceLink>, "page">,
) => (
  <PlaceLink
    {...props}
    page={
      chatAddress(
        `/lazurio/apps${props.at === "" ? "" : `?at=${encodeURIComponent(props.at)}`}`,
      ) ?? ""
    }
  />
);
