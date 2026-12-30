import { generateVAPIDKeys, sendNotification, type WebPushError } from "web-push";
import { z } from "zod";
import { hashToken } from "./auth";
import { pool } from "./db";
import { CONTACT } from "./site";

export type Notice = { title: string; body: string; url: string };
export type Device = { endpoint: string; p256dh: string; auth: string };
type Keys = { publicKey: string; privateKey: string };

// Notices go only to the services browsers really use. Otherwise a made-up
// address could have our server call any machine it can reach.
const SERVICES = /^(fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[\w-]+(\.[\w-]+)?\.notify\.windows\.com)$/;
export const endpoint = z.string().max(1000).refine((v) => {
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && SERVICES.test(u.hostname);
  } catch { return false; }
}, "This browser’s notification service is not supported.");
export const timeZone = z.string().max(60).refine((v) => {
  try { new Intl.DateTimeFormat("en", { timeZone: v }); return true; } catch { return false; }
}, "That time zone is not known.");

let keys: Promise<Keys> | undefined;
/** Everyone gets the same pair, even when two servers start at once: the first one saved wins. */
export function pushKeys() {
  return (keys ??= (async () => {
    const read = async () => (await pool().query("select value from app_keys where name = 'push'")).rows[0]?.value as Keys | undefined;
    const have = await read();
    if (have) return have;
    await pool().query("insert into app_keys (name, value) values ('push', $1) on conflict do nothing", [generateVAPIDKeys()]);
    return (await read())!;
  })().catch((e) => { keys = undefined; throw e; }));
}

export async function keepDevice(person: string, token: string, d: Device & { timeZone: string }) {
  await pool().query(
    `insert into push_devices (endpoint, person_id, session, p256dh, auth, time_zone) values ($1, $2, $3, $4, $5, $6)
     on conflict (endpoint) do update set person_id = $2, session = $3, p256dh = $4, auth = $5, time_zone = $6`,
    [d.endpoint, person, hashToken(token), d.p256dh, d.auth, d.timeZone],
  );
  // Plenty for one person; the oldest make room.
  await pool().query("delete from push_devices where person_id = $1 and endpoint not in (select endpoint from push_devices where person_id = $1 order by created_at desc limit 20)", [person]);
}

export type Delivery = "sent" | "gone" | "later";
/** Replaced in tests, where there is no push service to reach. */
export const courier = {
  async send(d: Device, notice: Notice): Promise<Delivery> {
    const { publicKey, privateKey } = await pushKeys();
    try {
      await sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(notice), {
        vapidDetails: { subject: `mailto:${CONTACT}`, publicKey, privateKey }, TTL: 12 * 3600, timeout: 8_000,
      });
      return "sent";
    } catch (e) {
      const status = (e as WebPushError).statusCode;
      if (status === 404 || status === 410) return "gone"; // The app was removed, or notifications turned off.
      console.error("push failed", status ?? (e as Error).message);
      return "later";
    }
  },
};

export async function deliver(d: Device, notice: Notice) {
  const out = await courier.send(d, notice);
  if (out === "gone") await pool().query("delete from push_devices where endpoint = $1", [d.endpoint]);
  return out;
}
