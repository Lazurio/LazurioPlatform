// What the parts of Apps share in their look.

export const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** The Apps screen uses rows through 30rem of list space, then two or three cards. */
export const cardGrid =
  "grid grid-cols-1 gap-3 [@container(max-width:30rem)]:grid-cols-1! @min-[19.75rem]:grid-cols-2 @min-[46rem]:grid-cols-3 @min-[46rem]:gap-4";

export const cardLook =
  "relative flex h-full min-h-39.5 min-w-0 flex-col rounded-2xl border bg-card p-3.5 @min-[46rem]:min-h-41 @min-[46rem]:p-5";

// Only the overview switches to rows. The new app page also uses cardLook.
export const appRow =
  "[@container(max-width:30rem)]:grid [@container(max-width:30rem)]:min-h-[60px] [@container(max-width:30rem)]:grid-cols-[34px_minmax(0,1fr)_auto] [@container(max-width:30rem)]:grid-rows-2 [@container(max-width:30rem)]:items-center [@container(max-width:30rem)]:gap-x-3 [@container(max-width:30rem)]:rounded-[12px] [@container(max-width:30rem)]:px-3 [@container(max-width:30rem)]:py-2.5 [@container(max-width:30rem)]:pointer-coarse:py-[7px] [@container(max-width:30rem)]:text-start";
