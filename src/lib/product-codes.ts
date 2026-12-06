// Product codes: every category owns a block of 1,000 numbers (1000, 2000, …) and each variant gets the next free
// number in its category's block, so staff can punch "2014" at the till instead of typing a name.
// ponytail: 999 codes per category; give a category a second block if one ever fills.
export const CODE_BLOCK = 1000;

/** The next category block: one past the highest block in use. */
export const nextCategoryStart = (starts: (number | null)[]) => Math.max(0, ...starts.filter((s): s is number => s != null)) + CODE_BLOCK;

/** Codes for `count` new variants in a block, after the highest code already used in it. */
export function nextCodes(start: number, used: (string | null)[], count: number): string[] {
  const inBlock = used.map(Number).filter((n) => n > start && n < start + CODE_BLOCK);
  const from = Math.max(start, ...inBlock) + 1;
  if (from + count - 1 >= start + CODE_BLOCK) throw new Error(`Product-code block ${start} is full`);
  return Array.from({ length: count }, (_, i) => String(from + i));
}
