/**
 * The engine works in whole numbers, but older versions stored any number a client sent. A slot that
 * is not one lies outside every timeline, so it never wins a card.
 */
export const storedSlot = (index: number): number =>
  Number.isSafeInteger(index) ? index : Number.MAX_SAFE_INTEGER;
