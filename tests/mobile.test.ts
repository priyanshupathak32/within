import { expect, test } from "vitest";
import { CURRENCIES } from "@/lib/budget";
import { dayName, formatMoney, monthName } from "../mobile/src/format";

test("the phone writes money exactly as the website does", () => {
  for (const currency of CURRENCIES) {
    const web = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en", { style: "currency", currency, currencyDisplay: "narrowSymbol", trailingZeroDisplay: "stripIfInteger" } as Intl.NumberFormatOptions);
    for (const n of [0, 1, 99, 100, 99999, 100000, 1234567, 10000000, 123456789, 99999999999999])
      expect(formatMoney(n, currency).replace(/\u00a0/g, " ")).toBe(web.format(n / 100).replace(/\u00a0/g, " "));
  }
  expect(formatMoney(-150, "INR")).toBe("−₹1.50");
});

test("dates in words", () => {
  expect(dayName("2027-01-01")).toBe("Fri, 1 Jan");
  expect(monthName("2026-12")).toBe("December 2026");
});
