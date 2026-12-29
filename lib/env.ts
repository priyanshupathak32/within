import { z } from "zod";

const schema = z
  .object({
    NODE_ENV: z.string().default("development"),
    DATABASE_URL: z.string().min(1),
    APP_URL: z.url().default("http://localhost:3000"),
    SMTP_URL: z.string().optional(),
    MAIL_FROM: z.string().default("Within <no-reply@localhost>"),
    // How many reverse proxies you run in front of the app. Decides which
    // X-Forwarded-For entry can be believed.
    TRUSTED_PROXY_HOPS: z.coerce.number().int().min(1).default(1),
    // Everyone shares one database, so no one person may fill it.
    MAX_TRANSACTIONS_PER_USER: z.coerce.number().int().min(1).default(50_000),
    DB_POOL_MAX: z.coerce.number().int().min(1).default(10),
  })
  .refine((e) => e.NODE_ENV !== "production" || e.SMTP_URL, {
    message: "SMTP_URL is required in production: password resets depend on it",
  });

let cached: z.infer<typeof schema> | undefined;

/** Read on first use, not at import, so `next build` needs no secrets. */
export function env() {
  if (cached) return cached;
  const given = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
  // Vercel supplies its own public address; APP_URL overrides it.
  if (!given.APP_URL && given.VERCEL_PROJECT_PRODUCTION_URL) given.APP_URL = `https://${given.VERCEL_PROJECT_PRODUCTION_URL}`;
  const parsed = schema.safeParse(given);
  if (!parsed.success) throw new Error(`Bad configuration:\n${z.prettifyError(parsed.error)}`);
  return (cached = parsed.data);
}
