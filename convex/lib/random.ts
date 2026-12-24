/** The game's randomness. The rules engine is deterministic, so every draw happens before it runs. */

export function shuffleArray<T>(array: readonly T[]): T[] {
  const shuffled = [...array];

  for (let i = shuffled.length - 1; i >= 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    // oxlint-disable-next-line typescript/no-non-null-assertion, typescript/no-unnecessary-type-assertion
    const temp = shuffled[i]!;
    // oxlint-disable-next-line typescript/no-non-null-assertion
    shuffled[i] = shuffled[j]!;
    shuffled[j] = temp;
  }

  return shuffled;
}

/** Draws up to `count` different items. */
export function drawItems<T>(items: readonly T[], count: number): T[] {
  const remaining = [...items];
  return Array.from({ length: Math.min(count, items.length) }).flatMap(() =>
    remaining.splice(Math.floor(Math.random() * remaining.length), 1),
  );
}
