// Written out rather than left to Intl, whose support varies between phones.
const SYMBOLS: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£", AED: "AED ", AUD: "$", CAD: "$", CHF: "CHF ", NZD: "$", SGD: "$", ZAR: "R " };

export function formatMoney(minor: number, currency: string) {
  const abs = Math.abs(minor), whole = String(Math.floor(abs / 100)), cents = abs % 100;
  const grouped = currency === "INR" ? whole.replace(/(\d)(?=(\d\d)+\d$)/g, "$1,") : whole.replace(/(\d)(?=(\d{3})+$)/g, "$1,");
  return `${minor < 0 ? "−" : ""}${SYMBOLS[currency] ?? currency + " "}${grouped}${cents ? "." + String(cents).padStart(2, "0") : ""}`;
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const monthOnly = (m: string) => MONTHS[+m.slice(5, 7) - 1]!;
export const monthName = (m: string) => `${monthOnly(m)} ${m.slice(0, 4)}`;
export const weekday = (d: string) => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay();
export const dayName = (d: string) => `${DAYS[weekday(d)]}, ${+d.slice(8, 10)} ${monthOnly(d).slice(0, 3)}`;
