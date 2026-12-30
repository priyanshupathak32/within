import type { Metadata } from "next";
import Link from "next/link";
import { Legal } from "@/components/legal";
import { CONTACT, OPERATOR, POLICY_DATE } from "@/lib/site";

export const metadata: Metadata = { title: "Terms", description: "The terms for using Within." };

export default function TermsPage() {
  return (
    <Legal title="Terms" intro={
      <>
        <p>By creating an account you agree to these terms and to how your data is handled in the <Link href="/privacy">privacy page</Link>.</p>
        <p className="small mute">Within is run by {OPERATOR}. Last changed on {POLICY_DATE}.</p>
      </>
    }>
      <h2>What Within is</h2>
      <p>A tool for keeping track of your own spending. It does not hold or move money, and marking a debt as paid only records that you say it was paid. Its suggestions are sums worked out from what you enter. They are not financial, tax or legal advice.</p>
      <h2>Your account</h2>
      <p>You must be 18 or over. Keep your password to yourself, and use an email address you can reach, since it is the only way to recover your account.</p>
      <h2>Fair use</h2>
      <p>Don’t try to reach other people’s data, disrupt the service, send unwanted invitations, or use Within for anything unlawful. An account that does may be closed.</p>
      <h2>Your data is yours</h2>
      <p>You can download your transactions and delete your account at any time. In a shared budget, everyone in it can change or delete what is there, so share only with people you trust.</p>
      <h2>No guarantees</h2>
      <p>Within is free and is provided as it is. It may have mistakes, be unavailable, or lose data, so check important figures against your bank and keep your own copy. As far as the law allows, {OPERATOR} is not liable for losses that come from using it. Nothing here takes away rights that the law gives you.</p>
      <h2>Changes and ending</h2>
      <p>If these terms change in a way that matters, or the service is going to close, you will be told by email or in the app beforehand, with time to download your data.</p>
      <h2>Law and contact</h2>
      <p>These terms are governed by the laws of India. Questions go to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
    </Legal>
  );
}
