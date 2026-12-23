// How flower and pre-rolls are graded, in the order the shop shows them. The grade is the product's `line`.
export const GRADES = [
  { key: "GREENHOUSE", name: "Greenhouse" },
  { key: "INDOOR", name: "Indoor" },
  { key: "EXOTICS", name: "Exotics" },
  { key: "HH_CRAFT", name: "HH Craft" },
] as const;

export type GradeKey = (typeof GRADES)[number]["key"];

/** The grade a product line names, or null for the other lines (House, Heritage…). */
export const gradeOf = (line: string | null | undefined) => GRADES.find((g) => g.key === line) ?? null;

/** Where a line sorts: grades in shop order, everything else after them. */
export const gradeRank = (line: string | null | undefined) => {
  const i = GRADES.findIndex((g) => g.key === line);
  return i < 0 ? GRADES.length : i;
};
