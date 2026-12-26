import type { SVGProps } from "react";
import { type IconName, iconPaths } from "./paths";

export type IconProps = Omit<SVGProps<SVGSVGElement>, "name"> &
  Readonly<{ size?: number | string }>;

/** One of Lazurio's own icons, in the current colour. Its control or the
 * text beside it says what it means, so assistive technology skips it. */
export function Icon({
  name,
  size = 24,
  ...props
}: IconProps & Readonly<{ name: IconName }>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d={iconPaths[name]} />
    </svg>
  );
}
