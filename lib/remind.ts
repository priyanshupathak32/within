/** A WhatsApp link with the message written. The person still presses send themselves. */
export function reminder(r: { name: string; phone: string | null; amount: string; due: string | null; upi: string | null; currency: string }) {
  const text = `Hi ${r.name}, a gentle reminder that ${r.amount} is pending${r.due ? `, due ${r.due}` : ""}.${r.upi ? ` You can pay on UPI: ${r.upi}.` : ""} Thank you!`;
  return `https://wa.me/${whatsappNumber(r.phone, r.currency)}?text=${encodeURIComponent(text)}`;
}

/** WhatsApp wants the country code. An Indian number is often typed without it. Empty lets the person pick a chat. */
export function whatsappNumber(phone: string | null, currency: string) {
  if (!phone) return "";
  if (phone.startsWith("+")) return phone.slice(1);
  const n = phone.replace(/^0+/, "");
  if (currency === "INR" && n.length === 10) return `91${n}`;
  return n.length > 10 ? n : ""; // Without a country code it could reach a stranger.
}
