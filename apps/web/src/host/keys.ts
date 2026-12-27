/** Whether a key still belongs to characters being composed, as Japanese is
 * typed: Enter and Escape then take or drop those. Safari ends a composition
 * first and names the key after. */
export const composing = (event: KeyboardEvent): boolean =>
  event.isComposing || event.keyCode === 229;
