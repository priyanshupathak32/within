import { z } from "zod";
import { CURRENCIES } from "./budget";

const MAX = 100_000_000_000_000;

export const email = z.string().trim().max(254).pipe(z.email("Enter a valid email address."));
export const newPassword = z
  .string()
  .min(10, "Use at least 10 characters for the password.")
  .max(200, "That password is too long.");
export const password = z.string().min(1, "Enter your password.").max(200);
export const token = z.string().min(20, "That link is not valid.").max(100, "That link is not valid.");
export const personName = z.string().trim().max(80, "Use 80 characters or fewer for your name.");
export const currency = z.enum(CURRENCIES, "Choose a currency from the list.");

export const uuid = z.uuid("Not found.");
export const month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, "Month must look like 2026-12.");
export const date = z.iso.date("Enter a valid date.").refine((d) => d >= "2000-01-01" && d <= "2100-12-31", "Enter a date after 2000.");

export const categoryName = z.string().trim().min(1, "Give the category a name.").max(40, "Use 40 characters or fewer for the name.");
export const limitAmount = z.int("Enter a valid limit.").min(0, "A limit cannot be negative.").max(MAX, "That limit is too large.");

const amount = z.int("Enter a valid amount.").min(1, "Enter an amount above zero.").max(MAX, "That amount is too large.");
const note = z.string().trim().max(200, "Use 200 characters or fewer for the note.");

export const newTransaction = z.object({
  /** Set by the client so that a retry cannot record the same purchase twice. */
  id: z.uuid().optional(),
  /** Null for income. */
  categoryId: z.uuid("Choose a category.").nullable(),
  amount,
  spentOn: date,
  note: note.default(""),
  /** Someone in the budget; the person adding it when left out. */
  paidBy: z.uuid("Choose someone in this budget.").optional(),
});
export const transactionPatch = z
  .object({ categoryId: z.uuid("Choose a category.").nullable(), amount, spentOn: date, note, paidBy: z.uuid("Choose someone in this budget.") })
  .partial();

export const transactionAmount = amount;
export const accountName = z.string().trim().min(1, "Give it a name.").max(40, "Use 40 characters or fewer for the name.");
export const balance = z.int("Enter a valid balance.").min(0, "Enter the balance without a minus sign.").max(MAX, "That balance is too large.");
export const goal = z.object({
  name: z.string().trim().min(1, "Give the goal a name.").max(40, "Use 40 characters or fewer for the name."),
  target: amount,
  dueOn: date.nullable().default(null),
});
export const budgetName = z.string().trim().min(1, "Give the budget a name.").max(40, "Use 40 characters or fewer for the name.");
