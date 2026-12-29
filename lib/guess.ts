// Guesses a category from what someone typed or what their bank printed.

export type Known = { note: string; categoryId: string };
type Category = { id: string; name: string };

// Shops people meet every day, matched to words likely to be in a category's name.
const HINTS: [RegExp, RegExp][] = [
  [/swiggy|zomato|restaurant|cafe|coffee|starbucks|mcdonald|domino|kfc|pizza|lunch|dinner|breakfast|chai|snack/, /eat|dining|food|restaurant/],
  [/blinkit|zepto|instamart|bigbasket|dmart|grocer|supermarket|kirana|vegetable|milk|walmart|tesco|aldi|lidl/, /grocer|food/],
  [/uber|ola\b|rapido|metro|irctc|petrol|fuel|diesel|parking|fastag|taxi|cab\b|bus\b|train/, /transport|travel|fuel|commute|car/],
  [/electric|water bill|broadband|airtel|jio|vodafone|recharge|internet|gas bill|bescom|tata power|mobile bill/, /bill|utilit/],
  [/netflix|spotify|prime video|hotstar|movie|cinema|bookmyshow|steam|pvr|concert/, /fun|entertain|subscription|leisure/],
  [/amazon|flipkart|myntra|ajio|meesho|ikea|clothes|shoes/, /shop|cloth/],
  [/pharma|chemist|apollo|1mg|hospital|clinic|doctor|dentist|medicine|gym/, /health|medic|fitness/],
  [/\brent\b|landlord/, /rent|hous|home/],
];

// Letters of any script, without \\p{L}: the phone app's JavaScript engine may not know it.
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z\u00c0-\u1fff\u2c00-\u2fef\u3040-\uffef]{3,}/g) ?? []);

/** Returns a function so that the history is prepared once for many rows. */
export function guesser(known: Known[], categories: Category[]) {
  const live = new Set(categories.map((c) => c.id));
  const usable = known.filter((k) => live.has(k.categoryId));
  const exact = new Map(usable.map((k) => [k.note.toLowerCase(), k.categoryId]));
  // A word counts only if it has always meant the same category.
  const byWord = new Map<string, string | null>();
  for (const k of usable) for (const w of words(k.note)) byWord.set(w, byWord.has(w) && byWord.get(w) !== k.categoryId ? null : k.categoryId);

  return (note: string): string | null => {
    const text = note.trim().toLowerCase();
    if (text.length < 3) return null;
    if (exact.has(text)) return exact.get(text)!;
    const votes = new Map<string, number>();
    for (const w of words(text)) {
      const id = byWord.get(w);
      if (id) votes.set(id, (votes.get(id) ?? 0) + w.length);
    }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    if (best) return best[0];
    for (const c of categories) if (c.name.length > 2 && words(text).has(c.name.toLowerCase())) return c.id;
    for (const [shop, name] of HINTS)
      if (shop.test(text)) {
        const hit = categories.find((c) => name.test(c.name.toLowerCase()));
        if (hit) return hit.id;
      }
    return null;
  };
}
