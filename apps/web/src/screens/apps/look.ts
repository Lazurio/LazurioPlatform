// What the parts of Apps share in their look.

export const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Three cards beside each other, on a phone two, very narrow one. */
export const cardGrid =
  "grid grid-cols-1 gap-3 @min-[19.75rem]:grid-cols-2 @min-[46rem]:grid-cols-3 @min-[46rem]:gap-4";

export const cardLook =
  "relative flex h-full min-h-39.5 min-w-0 flex-col rounded-2xl border bg-card p-3.5 @min-[46rem]:min-h-41 @min-[46rem]:p-5";
