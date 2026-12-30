import type { Metadata } from "next";
import { Legal } from "@/components/legal";
import { CONTACT, OPERATOR, POLICY_DATE } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy", description: "What Within stores, who can see it, and how to delete it." };
const Mail = () => <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

// Keep this true. When the app starts storing, sharing or logging something new, change it here in the same commit.
export default function PrivacyPage() {
  return (
    <Legal title="Privacy" intro={
      <>
        <p>Within stores what you type into it so that it can show you your budget on any device. It has no adverts and no tracking, and your data is not sold or shared for marketing.</p>
        <p className="small mute">Within is run by {OPERATOR}. Last changed on {POLICY_DATE}.</p>
      </>
    }>
      <h2>What is stored</h2>
      <ul>
        <li><strong>Your account:</strong> your email address, your name if you give one, your currency, and your password in a scrambled form that cannot be turned back into the password.</li>
        <li><strong>Your budget:</strong> the categories, limits, expenses, income, notes, repeating payments, loans, goals and account balances you enter or import.</li>
        <li><strong>People you add:</strong> the names, phone numbers, amounts and notes you enter for people you lend to, borrow from or split with. They are not contacted by us. A WhatsApp reminder opens in your own WhatsApp, and is sent only if you send it. Your UPI ID, if you add one, is used only to write those reminders. Please add only what you need about others.</li>
        <li><strong>Shared budgets:</strong> who is in each one, who paid for what, how it was split, and who paid whom back. If you invite someone by email, their address is kept until they join, you cancel, or the invitation runs out after 7 days.</li>
        <li><strong>Reminders, if you turn them on:</strong> an address for your device given by its notification service, your time zone, and which reminders were already sent.</li>
        <li><strong>For security:</strong> when you signed in and last used the app, and a short record of attempts to sign in, sign up, reset a password or use a link sent by email. That record includes the IP address and, for sign-ins and resets, the email address entered.</li>
      </ul>
      <p>Within never asks for bank passwords, card numbers or access to your bank. A bank statement you import is read on your own device; only the payments you choose to import are sent, and not the file.</p>

      <h2>Who can see it</h2>
      <ul>
        <li><strong>You</strong>, when signed in.</li>
        <li><strong>People in a shared budget</strong> see everything in that budget, including its People list, along with your name and email address. They cannot see your personal budget.</li>
        <li><strong>{OPERATOR}</strong>, who runs the service, can technically reach the database. That access is for keeping the service working, fixing a problem you report, or where the law requires it.</li>
        <li><strong>The companies that run the service:</strong> Vercel, which hosts the app and sees requests to it, including IP addresses; Neon, which hosts the database; and Brevo, which delivers our emails and so receives your address. They handle it on our behalf.</li>
      </ul>
      <p>If you turn on reminders, each one reaches your device through your browser’s notification service, run by Google, Apple, Mozilla or Microsoft. It is encrypted, so they can pass it on but not read it.</p>
      <p>The app and its database run in Singapore. These companies work internationally, so some handling, such as delivering an email, can take place in other countries.</p>

      <h2>On your device</h2>
      <p>One cookie keeps you signed in. The app also keeps its screens, your latest numbers and any unsent expenses on your device so that it works without internet. Signing out removes these and stops reminders. On a device you share, sign out when you finish.</p>

      <h2>How long it is kept</h2>
      <ul>
        <li>Your account and budget are kept until you delete them.</li>
        <li>A sign-in ends after 30 days without use. Reminders stop with it. The list of reminders already sent is cleared after about 60 days. The record of sign-in attempts is cleared after about a day, or the next time the service is used after that.</li>
        <li>Our providers may hold short-lived logs and database recovery copies. Deleted data can stay in these for up to 30 days before it is gone.</li>
      </ul>

      <h2>What you can do</h2>
      <ul>
        <li><strong>See it and take a copy:</strong> Settings, then Download transactions.</li>
        <li><strong>Correct it:</strong> edit any entry, or your name, currency and UPI ID in Settings.</li>
        <li><strong>Delete it:</strong> Settings, then Delete account. This erases your account and personal budget at once. A shared budget you own passes to the person who has been in it longest, or is erased if you are the only one in it. Entries you made in shared budgets stay for the others, without your name.</li>
      </ul>
      <p>For anything else, including a copy of data the download leaves out, a correction you can’t make yourself, a complaint, or withdrawing your consent, write to <Mail />. You will get an answer within 30 days. If you are in India and are not satisfied with it, you can take a complaint to the Data Protection Board of India.</p>

      <h2>Keeping it safe</h2>
      <p>Connections are encrypted, and the database itself keeps each budget apart from the others. No service can promise perfect security. If a breach affects your data, you will be told by email, along with what happened and what to do.</p>

      <h2>Age</h2>
      <p>Within is for people aged 18 and over. If you believe someone younger has an account, write to us and it will be deleted.</p>

      <h2>Changes</h2>
      <p>If this page changes in a way that matters to you, you will be told by email or in the app before it takes effect.</p>
    </Legal>
  );
}
