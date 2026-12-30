// Expenses waiting to reach the server. Shared by the website and the phone app.
import type { Summary } from "./budget";

export type Entry = { id: string; categoryId: string | null; amount: number; spentOn: string; note: string; paidBy?: string; split?: Record<string, number> | null; lend?: { contactId: string; amount: number }[] };
/** `budget` is empty for the personal one. `problem` is set when the server refused it, so a person must decide. */
export type Waiting = Entry & { budget: string; problem?: string };

/** What came of sending one: taken, refused for good, or not possible right now. */
export type Outcome = "sent" | "later" | { refused: string };
type Parts = {
  read: () => Promise<Waiting[]> | Waiting[];
  write: (items: Waiting[]) => Promise<void> | void;
  send: (item: Waiting) => Promise<Outcome>;
  changed: (items: Waiting[]) => void;
};

/** No signal, signed out, busy or a server fault can all pass; anything else will not. */
export const outcomeOf = (status: number, message: string): Outcome =>
  status === 0 || status === 401 || status === 429 || status >= 500 ? "later" : { refused: message };

/**
 * An expense goes here first and to the server second, so one typed without
 * signal is never lost. Each carries its own id: if a reply goes missing and
 * the entry is sent again, the server keeps one.
 */
export class Outbox {
  private sending: Promise<number> | null = null;
  private again = false;
  constructor(private parts: Parts) {}

  async open() {
    this.parts.changed(await this.parts.read());
  }
  // Read afresh each time: another tab may have changed the list.
  private async edit(fn: (items: Waiting[]) => Waiting[]) {
    const items = fn(await this.parts.read());
    await this.parts.write(items);
    this.parts.changed(items);
  }
  add = (e: Waiting) => this.edit((items) => [...items.filter((x) => x.id !== e.id), e]);
  discard = (id: string) => this.edit((items) => items.filter((x) => x.id !== id));
  find = async (id: string) => (await this.parts.read()).find((x) => x.id === id);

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
      for (const item of (await this.parts.read()).filter((x) => !x.problem)) {
        const outcome = await this.parts.send(item);
        if (outcome === "later") return answered;
        answered++;
        if (outcome === "sent") await this.discard(item.id);
        else await this.edit((items) => items.map((x) => (x.id === item.id ? { ...x, problem: outcome.refused } : x)));
      }
    } while (this.again);
    return answered;
  }
}

/** Counts waiting entries into a month's totals, so the screen is right before they are sent. */
export function withWaiting(s: Summary, waiting: Waiting[]): Summary {
  if (!waiting.length) return s;
  const add = (list: number[], match: (e: Waiting) => boolean) =>
    list.map((n, i) => n + waiting.filter((e) => s.months[i] === e.spentOn.slice(0, 7) && match(e)).reduce((t, e) => t + e.amount, 0));
  return {
    ...s,
    income: add(s.income, (e) => e.categoryId === null),
    categories: s.categories.map((c) => ({ ...c, spent: add(c.spent, (e) => e.categoryId === c.id) })),
  };
}
