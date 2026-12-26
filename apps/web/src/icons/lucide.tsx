// What the components taken from T3 Code import as `lucide-react` (the alias
// is in tsconfig.json): Lazurio's own drawing where there is one, lucide's
// where there is none. The components stay as T3 wrote them.
import { Icon, type IconProps } from "./Icon";
import type { IconName } from "./paths";

// Lucide's own module by its path, which the alias leaves alone. A name
// exported below stands before the same one of the star.
export * from "lucide-react/dist/esm/lucide-react.js";

const own = (name: IconName) => {
  const Own = (props: IconProps) => <Icon {...props} name={name} />;
  Own.displayName = `Icon(${name})`;
  return Own;
};

export const ArrowDownIcon = own("lower");
export const ArrowLeftIcon = own("back");
export const ArrowRightIcon = own("right");
export const ArrowUpIcon = own("up");
export const CheckIcon = own("check");
export const ChevronDownIcon = own("down");
export const ChevronRightIcon = own("next");
export const ChevronsUpDownIcon = own("arrows");
export const DownloadIcon = own("download");
export const EllipsisIcon = own("dots");
export const ExternalLinkIcon = own("external");
export const EyeIcon = own("eye");
export const FolderIcon = own("files");
export const LinkIcon = own("link");
export const MinusIcon = own("minus");
export const PlusIcon = own("plus");
export const SearchIcon = own("search");
export const SettingsIcon = own("gear");
export const TriangleAlertIcon = own("alert");
export const XIcon = own("close");
