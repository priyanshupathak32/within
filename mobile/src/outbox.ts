import type { Summary } from "../../lib/budget";
import { api, readFile, RequestError, writeFile } from "./api";

export type Entry = { id: string; categoryId: string | null; amount: number; spentOn: string; note: string; paidBy?: string };
/** An expense saved on the phone. `problem` is set when the server refused it, so a person must decide. */
export type Waiting = Entry & { budget: string; problem?: string };

/**
 * Expenses go here first and to the server second, so one typed without
 * signal is never lost. Each carries its own id: if a reply goes missing and
 * the entry is sent again, the server keeps one.
 */
export class Outbox {
  private items: Waiting[] = [];
  private sending: Promise<number> | null = null;
  private again = false;
  constructor(private file: string, private changed: (items: Waiting[]) => void) {}

  async open() {
    this.items = (await readFile<Waiting[]>(this.file)) ?? [];
    this.changed(this.items);
  }
  private async keep(items: Waiting[]) {
    this.items = items;
    await writeFile(this.file, items);
    this.changed(items);
  }
  async add(e: Waiting) {
    await this.keep([...this.items.filter((x) => x.id !== e.id), e]);
  }
  async discard(id: string) {
    await this.keep(this.items.filter((x) => x.id !== id));
  }

  /** Sends what it can and returns how many the server answered, taken or refused. Calls during a send make it look once more. */
  send(): Promise<number> {
    if (this.sending) {
      this.again = true;
      return this.sending;
    }
    this.sending = this.run().finally(() => { this.sending = null; });
    return this.sending;
  }
  private async run() {
    let answered = 0;
    do {
      this.again = false;
      for (const item of this.items.filter((x) => !x.problem)) {
        const { budget, problem: _, ...body } = item;
        try {
          await api("/transactions", "POST", body, budget);
          answered++;
          await this.discard(item.id);
        } catch (e) {
          const status = e instanceof RequestError ? e.status : 0;
          // No signal, signed out, busy or a server fault: everything keeps for later.
          if (status === 0 || status === 401 || status === 429 || status >= 500) return answered;
          answered++;
          await this.keep(this.items.map((x) => (x.id === item.id ? { ...x, problem: (e as RequestError).message } : x)));
        }
      }
    } while (this.again);
    return answered;
  }
}

/** Counts waiting entries into a month's totals, so the screen is right before they are sent. */
export function withWaiting(s: Summary, waiting: Waiting[]): Summary {
  if (!waiting.length) return s;
  const at = (e: Entry) => s.months.indexOf(e.spentOn.slice(0, 7));
  const add = (list: number[], match: (e: Waiting) => boolean) =>
    list.map((n, i) => n + waiting.filter((e) => at(e) === i && match(e)).reduce((t, e) => t + e.amount, 0));
  return {
    ...s,
    income: add(s.income, (e) => e.categoryId === null),
    categories: s.categories.map((c) => ({ ...c, spent: add(c.spent, (e) => e.categoryId === c.id) })),
  };
}
