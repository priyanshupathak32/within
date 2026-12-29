import { after } from "next/server";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "./env";

type Mail = { to: string; subject: string; text: string };
let transport: Transporter | undefined;

/** Without SMTP (development and tests) mail lands here and in the console. */
export const outbox: Mail[] = [];

/** Sent after the response, so a reply's timing never shows whether mail went out. */
export function sendMail(mail: Mail) {
  const job = async () => {
    try {
      const { SMTP_URL, MAIL_FROM, NODE_ENV } = env();
      if (!SMTP_URL) {
        outbox.push(mail);
        if (NODE_ENV !== "test") console.log(`\n--- mail to ${mail.to}: ${mail.subject}\n${mail.text}\n---\n`);
        return;
      }
      transport ??= nodemailer.createTransport(SMTP_URL);
      await transport.sendMail({ from: MAIL_FROM, ...mail });
    } catch (e) {
      console.error("mail failed", (e as Error).message);
    }
  };
  try {
    after(job);
  } catch {
    void job(); // Outside a Next request, as in tests.
  }
}

export const link = (path: string, token: string) => `${env().APP_URL.replace(/\/$/, "")}${path}?token=${token}`;

export const verifyMail = (to: string, token: string) =>
  sendMail({
    to,
    subject: "Confirm your email",
    text: `Confirm this address for your Within account:\n\n${link("/verify", token)}\n\nThe link works for 3 days. If you did not sign up, ignore this email.`,
  });

export const resetMail = (to: string, token: string) =>
  sendMail({
    to,
    subject: "Reset your password",
    text: `Choose a new password for your Within account:\n\n${link("/reset", token)}\n\nThe link works once, for 1 hour. If you did not ask for this, ignore this email and your password stays the same.`,
  });

// Says who by address only: names are free text and could carry a lure.
export const inviteMail = (to: string, from: string, token: string) =>
  sendMail({
    to,
    subject: "You’re invited to share a budget",
    text: `${from} invited you to share a budget on Within:\n\n${link("/join", token)}\n\nThe link works once, for 7 days. If you don’t know them, ignore this email.`,
  });
