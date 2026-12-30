import { expect, test } from "vitest";
import { whatsappNumber } from "@/lib/remind";

test("WhatsApp numbers: country code added only when it is safe to", () => {
  for (const [typed, currency, sent] of [["9876543210", "INR", "919876543210"], ["09876543210", "INR", "919876543210"], ["+14155550123", "INR", "14155550123"], ["919876543210", "INR", "919876543210"], ["4155550123", "USD", ""], [null, "INR", ""]] as const)
    expect(whatsappNumber(typed, currency)).toBe(sent);
});
