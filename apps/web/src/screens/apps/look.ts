// What the parts of Apps share in their look.

export const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Three cards beside each other, on a phone two, very narrow one. Rows in a
 * narrow `panel` (styles.css). */
export const cardGrid =
  "grid grid-cols-1 gap-3 @min-[19.75rem]:grid-cols-2 panel:grid-cols-1 @min-[46rem]:grid-cols-3 @min-[46rem]:gap-4";

export const cardLook =
  "relative flex h-full min-h-39.5 min-w-0 flex-col rounded-2xl border bg-card p-3.5 @min-[46rem]:min-h-41 @min-[46rem]:p-5";

export const stoneSize =
  "size-11 panel:row-span-2 panel:size-[34px] @min-[46rem]:size-13.5";

// Only the overview switches to rows. The new app page also uses cardLook.
export const appRow =
  "panel:grid panel:min-h-[60px] panel:grid-cols-[34px_minmax(0,1fr)_auto] panel:grid-rows-2 panel:items-center panel:gap-x-3 panel:rounded-[12px] panel:px-3 panel:py-2.5 panel:text-start";
