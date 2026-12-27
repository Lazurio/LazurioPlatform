// `src/env.ts` (T3 Code's) asks for the bridge of T3's desktop app, which a
// screen in a frame never has.
interface Window {
  readonly desktopBridge?: unknown;
}

// The path by which `icons/lucide.tsx` takes the whole of lucide has no types
// of its own; the package's root, which has them, is what the alias replaces.
declare module "lucide-react/dist/esm/lucide-react.js" {
  export * from "lucide-react/dist/lucide-react";
}

// The build takes the stylesheet. TypeScript 7 wants a declaration even for an
// import that takes no value from the file.
declare module "*.css";
