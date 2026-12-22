import type { ExpenseCategory } from "@/generated/prisma/enums";

/** Store running costs in the order a manager thinks of them, with their plain names. Used by every form, list and report. */
export const EXPENSE_LABEL: Record<ExpenseCategory, string> = {
  RENT: "Rent",
  ELECTRICITY: "Electricity",
  WATER: "Water & sewage",
  RATES: "Rates & refuse",
  TELECOMS: "Phone & internet",
  UTILITIES: "Other utilities",
  SALARIES: "Salaries & wages",
  SECURITY: "Security",
  SUPPLIES: "Supplies",
  MARKETING: "Local marketing",
  BANK_FEES: "Bank & card fees",
  OTHER: "Other",
};
export const EXPENSE_CATEGORIES = Object.keys(EXPENSE_LABEL) as ExpenseCategory[];
