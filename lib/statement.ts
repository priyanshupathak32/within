// Reads a bank's CSV file. Runs in the browser: the file itself is never uploaded.

export type StatementRow = { spentOn: string; note: string; amount: number; income: boolean; category: string };
export type Statement = { rows: StatementRow[]; unread: number };

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\ufeff/, "");
  const sample = src.slice(0, 5000);
  const sep = [",", ";", "\t", "|"].map((s) => [s, sample.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (ch === sep) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some(Boolean));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number) => {
  const year = y < 100 ? 2000 + y : y;
  const t = new Date(Date.UTC(year, m - 1, d));
  return year >= 2000 && year <= 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};

/** 05/12/26, 2026-12-05, 5 Dec 2026, Dec 5, 2026. `dayFirst` settles 05/12. */
export function readDate(text: string, dayFirst: boolean): string | null {
  const t = text.trim().toLowerCase().replace(/[t ]\d{1,2}:\d{2}.*$/, "");
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = t.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/);
  if (m) return dayFirst ? iso(+m[3]!, +m[2]!, +m[1]!) : iso(+m[3]!, +m[1]!, +m[2]!);
  m = t.match(/^(\d{1,2})[-/. ]*([a-z]{3})[a-z]*[-/., ]*(\d{2}|\d{4})$/);
  if (m) return iso(+m[3]!, MONTHS.indexOf(m[2]!) + 1, +m[1]!);
  m = t.match(/^([a-z]{3})[a-z]* (\d{1,2}),? (\d{4})$/);
  return m ? iso(+m[3]!, MONTHS.indexOf(m[1]!) + 1, +m[2]!) : null;
}

/** Minor units with a sign, and whether the bank marked it DR or CR. */
export function readAmount(text: string): { value: number; mark: "dr" | "cr" | null } | null {
  const t = text.toLowerCase();
  const mark = /\bcr\b|cr\.?$/.test(t) ? "cr" : /\bdr\b|dr\.?$/.test(t) ? "dr" : null;
  let n = t.replace(/[^\d.,()+-]/g, "").replace(/\.$/, "");
  const minus = /^\(.*\)$/.test(n) || n.includes("-");
  n = n.replace(/[()+-]/g, "");
  if (/,\d{1,2}$/.test(n)) n = n.replace(/\./g, "").replace(",", ".");
  n = n.replace(/,/g, "").replace(/^\.(?=\d+\.)/, "");
  if (!/^\d+(\.\d+)?$/.test(n)) return null;
  const value = Math.round(Number(n) * 100);
  return { value: minus ? -value : value, mark };
}

const find = (head: string[], ...tests: RegExp[]) => {
  for (const t of tests) {
    const i = head.findIndex((h) => t.test(h));
    if (i >= 0) return i;
  }
  return -1;
};

/** Throws an Error with a message for the person when the file is not a statement. */
export function readStatement(text: string, monthFirst = false): Statement {
  const table = parseCsv(text);
  // Banks print the account holder's details above the real header.
  const at = table.findIndex((r) => r.some((c) => /\bdate\b/i.test(c)) && r.some((c) => /amount|debit|credit|withdraw|deposit|paid (in|out)|money (in|out)/i.test(c)));
  if (at < 0) throw new Error("This file has no row naming a date and an amount column. Download the statement from your bank as CSV and try again.");
  const head = table[at]!.map((h) => h.toLowerCase());
  const col = {
    date: find(head, /^(transaction|txn|tran|booking)?\.? ?date$/, /\bdate\b/),
    note: find(head, /narration|description|particular|payee|merchant|details/, /^note|remark|memo|^name$|reference/),
    out: find(head, /debit|withdraw|paid out|money out/),
    in: find(head, /credit|deposit|paid in|money in/),
    type: find(head, /^(dr|cr|type|dr ?\/ ?cr|cr ?\/ ?dr|transaction type|debit ?\/ ?credit)\.?$/),
    amount: find(head, /^amount/, /amount/),
    category: find(head, /^category$/),
  };
  const split = col.out >= 0 && col.in >= 0 && col.out !== col.in;
  const body = table.slice(at + 1);

  // 05/12 is ambiguous. One date like 25/12 or 12/25 settles the whole file.
  let dayFirst = !monthFirst;
  for (const r of body) {
    const m = (r[col.date] ?? "").match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}/);
    if (m && +m[1]! > 12) { dayFirst = true; break; }
    if (m && +m[2]! > 12) { dayFirst = false; break; }
  }
  const signed = !split && body.some((r) => (readAmount(r[col.amount] ?? "")?.value ?? 0) < 0);

  const rows: StatementRow[] = [];
  let unread = 0;
  for (const r of body) {
    const spentOn = readDate(r[col.date] ?? "", dayFirst);
    let amount = 0, income = false;
    if (split) {
      const out = readAmount(r[col.out] ?? "")?.value ?? 0, inn = readAmount(r[col.in] ?? "")?.value ?? 0;
      income = !out && !!inn;
      amount = Math.abs(out || inn);
    } else {
      const a = readAmount(r[col.amount >= 0 ? col.amount : Math.max(col.out, col.in)] ?? "");
      const type = (r[col.type] ?? "").toLowerCase();
      amount = Math.abs(a?.value ?? 0);
      const category = (r[col.category] ?? "").toLowerCase();
      income =
        category === "income" ||
        (/^(cr|credit|deposit|income)/.test(type) || (!/^(dr|debit|withdraw|expense)/.test(type) && (a?.mark === "cr" || (a?.mark !== "dr" && signed && (a?.value ?? 0) > 0))));
    }
    if (!spentOn || !amount) {
      // Totals and opening balances have no date; only a dated line is worth reporting.
      if (spentOn) unread++;
      continue;
    }
    rows.push({ spentOn, amount, income, note: (r[col.note] ?? "").replace(/\s+/g, " ").replace(/^'(?=[=+\-@])/, "").slice(0, 200), category: r[col.category] ?? "" });
  }
  if (!rows.length) throw new Error("No payments could be read from this file. Check that it is the CSV version of your statement.");
  return { rows, unread };
}
