import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import * as webpush from "web-push";
import * as auth from "@/app/api/v1/auth/[action]/route";
import * as cron from "@/app/api/cron/[slot]/route";
import * as categories from "@/app/api/v1/categories/route";
import * as contacts from "@/app/api/v1/contacts/route";
import * as contact from "@/app/api/v1/contacts/[id]/route";
import * as loans from "@/app/api/v1/loans/route";
import * as me from "@/app/api/v1/me/route";
import * as reminders from "@/app/api/v1/me/reminders/route";
import * as trial from "@/app/api/v1/me/reminders/test/route";
import * as repeats from "@/app/api/v1/repeats/route";
import * as transactions from "@/app/api/v1/transactions/route";
import { pool } from "@/lib/db";
import { courier, endpoint, pushKeys, type Delivery, type Notice } from "@/lib/push";
import { localTime, remindAll, together } from "@/lib/reminders";

const sent: { to: string; notice: Notice }[] = [];
let answer: Delivery = "sent";
const real = courier.send;
courier.send = async (d, notice) => { sent.push({ to: d.endpoint, notice }); return answer; };
beforeEach(async () => { sent.length = 0; answer = "sent"; await pool().query("delete from push_devices"); });
afterAll(() => pool().end());

const call = async (h: any, method: string, token = "", body?: unknown, params = {}, qs = "") => {
  const res: Response = await h(new Request(`http://localhost:3000/x${qs}`, { method, headers: token ? { authorization: `Bearer ${token}` } : { "x-forwarded-for": `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` }, body: body ? JSON.stringify(body) : undefined }), { params: Promise.resolve(params) });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
};
const address = () => `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
const device = (to: string, timeZone = "Asia/Kolkata") => ({ endpoint: to, p256dh: "p".repeat(87), auth: "a".repeat(22), timeZone });
async function person(timeZone?: string) {
  const email = `r-${randomUUID()}@example.com`, password = "long enough pw";
  const { token, user } = (await call(auth.POST, "POST", "", { email, password, client: "mobile" }, { action: "signup" })).json;
  await call(me.PATCH, "PATCH", token, { currency: "INR" });
  const to = address();
  expect((await call(reminders.POST, "POST", token, device(to, timeZone))).status).toBe(204);
  const cat = (await call(categories.POST, "POST", token, { name: "Home", limit: 1000000, from: "2026-11" })).json.id;
  return { token, id: user.id as string, email, password, to, cat };
}
const NOON = new Date("2026-12-29T06:30:00Z"), TODAY = "2026-12-29"; // Noon in India.
const again = () => pool().query("update users set reminders_checked_at = '2000-01-01'");
const bill = (p: { token: string; cat: string }, note: string, startsOn: string, more = {}) => call(repeats.POST, "POST", p.token, { categoryId: p.cat, amount: 2000000, note, every: "month", startsOn, today: TODAY, ...more });
const titles = () => sent.map((s) => s.notice.title);

test("a bill is reminded of once, the day before, however often the job runs", async () => {
  const p = await person();
  await bill(p, "Rent", "2026-12-30");
  await bill(p, "Later", "2027-01-15");
  await bill(p, "Pay", "2026-12-30", { categoryId: null }); // Income is not a bill.
  await Promise.all(Array.from({ length: 4 }, () => remindAll(NOON)));
  expect(sent).toEqual([{ to: p.to, notice: { title: "Rent is due tomorrow", body: "₹20,000", url: "/app" } }]);
  await again();
  await Promise.all(Array.from({ length: 4 }, () => remindAll(NOON)));
  expect(sent).toHaveLength(1);
  await again();
  await remindAll(new Date("2027-01-29T06:30:00Z")); // Never opened since: January's is still worked out.
  expect(sent.at(-1)!.notice.title).toBe("Rent is due tomorrow");
});

test("everything due comes in one notice: bills, loans, people and how the month went", async () => {
  const p = await person();
  const now = new Date("2027-01-01T06:30:00Z");
  await bill(p, "Rent", "2027-01-02");
  await bill(p, "Phone", "2027-01-04", { every: "year", times: 1, amount: 30000 });
  const loan = { name: "Car", balance: 100000, rate: 0, emi: 25000, nextOn: "2027-01-03", today: TODAY };
  await call(loans.POST, "POST", p.token, loan);
  await call(loans.POST, "POST", p.token, { ...loan, name: "Recorded", categoryId: p.cat }); // Counted once, as a bill.
  for (const [name, got, dueOn] of [["Ravi", false, "2027-01-01"], ["Meera", true, "2027-01-02"], ["Late", false, "2026-12-20"]] as const) {
    const { id } = (await call(contacts.POST, "POST", p.token, { name, dueOn })).json;
    await call(contact.POST, "POST", p.token, { amount: 60000, got, on: TODAY }, { id });
  }
  await call(contacts.POST, "POST", p.token, { name: "Settled", dueOn: "2027-01-01" });
  await call(transactions.POST, "POST", p.token, { categoryId: p.cat, amount: 400000, spentOn: "2026-12-10" });
  await call(reminders.PATCH, "PATCH", p.token, { days: 3 });
  await remindAll(now);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.notice).toEqual({ title: "7 reminders", url: "/app", body: ["Rent is due tomorrow: ₹20,000", "Recorded is due on 3 Jan: ₹250", "Phone is due on 4 Jan: ₹300", "Car EMI is due on 3 Jan: ₹250", "Ravi should pay you ₹600 today", "And 2 more"].join("\n") });
  await again();
  await remindAll(new Date("2027-01-02T06:30:00Z"));
  expect(sent).toHaveLength(1); // Nothing new the next day.
});

test("nobody is woken, wherever they are, and the two daily runs reach everyone by day", async () => {
  expect(localTime("Asia/Kolkata", new Date("2026-12-31T20:00:00Z"))).toEqual({ day: "2027-01-01", hour: 1 });
  const p = await person("America/New_York");
  await bill(p, "Rent", "2026-12-30");
  await remindAll(new Date("2026-12-29T03:00:00Z"));
  expect(sent).toEqual([]);
  await remindAll(new Date("2026-12-29T15:00:00Z"));
  expect(titles()).toEqual(["Rent is due tomorrow"]);
  for (const at of ["2026-12-29", "2026-07-01"]) for (const zone of ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland", "Europe/London", "Europe/Berlin", "Africa/Johannesburg", "America/New_York", "America/Los_Angeles", "America/Sao_Paulo"])
    expect(["03:00", "03:59", "15:00", "15:59"].map((t) => localTime(zone, new Date(`${at}T${t}:00Z`)).hour).some((h) => h >= 7 && h < 22), zone).toBe(true);
});

test("one that could not be delivered is tried again, and a dead device is forgotten", async () => {
  const p = await person();
  await bill(p, "Rent", "2026-12-30");
  answer = "later";
  await remindAll(NOON);
  answer = "sent";
  await again();
  await remindAll(NOON);
  expect(titles()).toEqual(["Rent is due tomorrow", "Rent is due tomorrow"]);
  answer = "gone";
  expect((await call(trial.POST, "POST", p.token, { endpoint: p.to })).status).toBe(409);
  expect((await pool().query("select from push_devices where person_id = $1", [p.id])).rowCount).toBe(0);
});

test("it follows the sign-in: gone after signing out, a new password, or changing hands", async () => {
  const devices = async (id: string) => (await pool().query("select from push_devices where person_id = $1", [id])).rowCount;
  const a = await person();
  await call(auth.POST, "POST", a.token, {}, { action: "logout" });
  expect(await devices(a.id)).toBe(0);

  const b = await person();
  const other = (await call(auth.POST, "POST", "", { email: b.email, password: b.password, client: "mobile" }, { action: "login" })).json.token;
  await call(reminders.POST, "POST", other, device(address()));
  expect(await devices(b.id)).toBe(2);
  await call(me.PATCH, "PATCH", b.token, { password: "another long pw", currentPassword: b.password });
  expect(await devices(b.id)).toBe(1);

  const c = await person(); // Uses the phone after b, who is still signed in somewhere.
  await call(reminders.POST, "POST", c.token, device(b.to));
  expect([await devices(b.id), await devices(c.id)]).toEqual([0, 2]);
  expect((await call(trial.POST, "POST", b.token, { endpoint: c.to })).status).toBe(409); // Not his to use.
  expect((await call(reminders.DELETE, "DELETE", b.token, { endpoint: c.to })).status).toBe(204);
  expect(await devices(c.id)).toBe(2);
  expect(sent).toEqual([]);
  expect((await call(me.DELETE, "DELETE", c.token, { currentPassword: c.password })).status).toBe(204);
  expect(await devices(c.id)).toBe(0);
});

test("only real notification services are called", () => {
  for (const ok of [address(), "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-sg2p.notify.windows.com/w/?token=x", "https://sg2p.notify.windows.com/w"]) expect(endpoint.safeParse(ok).success, ok).toBe(true);
  for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/latest", "https://fcm.googleapis.com.evil.com/x", "https://evil.com/fcm.googleapis.com", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "https://evil.com/.notify.windows.com", "nonsense"]) expect(endpoint.safeParse(bad).success, bad).toBe(false);
});

test("the schedule's address answers anyone, or only the holder of a secret when one is set", async () => {
  expect((await call(cron.GET, "GET")).json).toEqual({ ok: true });
  vi.stubEnv("CRON_SECRET", "s3cret");
  expect((await call(cron.GET, "GET")).status).toBe(401);
  expect((await call(cron.GET, "GET", "wrong")).status).toBe(401);
  expect((await call(cron.GET, "GET", "s3cret")).status).toBe(200);
  vi.unstubAllEnvs();
});

test("a phone can read what is sent, and the key pair stays the same", async () => {
  expect(await pushKeys()).toEqual((await pool().query("select value from app_keys")).rows[0].value);
  const phone = createECDH("prime256v1"), secret = randomBytes(16), notice = together([{ key: "k", title: "Rent is due tomorrow", body: "₹20,000", url: "/app" }]);
  phone.generateKeys();
  const { body } = webpush.generateRequestDetails({ endpoint: address(), keys: { p256dh: phone.getPublicKey("base64url"), auth: secret.toString("base64url") } }, JSON.stringify(notice), { vapidDetails: { subject: "mailto:a@example.com", ...(await pushKeys()) } }) as unknown as { body: Buffer };
  const ece = createRequire(createRequire(import.meta.url).resolve("web-push"))("http_ece");
  expect(JSON.parse(ece.decrypt(body, { version: "aes128gcm", privateKey: phone, authSecret: secret }).toString())).toEqual(notice);
  expect(body.includes("Rent")).toBe(false);
  expect(real).not.toBe(courier.send);
});
