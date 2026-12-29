import type { Metadata } from "next";
import Link from "next/link";
import { JoinCard } from "@/components/join-card";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Join a shared budget" };

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token: raw } = await searchParams;
  const token = typeof raw === "string" && /^[\w-]{20,100}$/.test(raw) ? raw : "";
  const user = await currentUser();
  const next = `?next=${encodeURIComponent(`/join?token=${token}`)}`;
  return (
    <div className="auth">
      <main className="stack">
        <Link href="/" className="brand">Within</Link>
        {user ? (
          <JoinCard token={token} email={user.email} />
        ) : (
          <>
            <h1>You’re invited to share a budget</h1>
            <p>Sign in or create a free account to see who invited you.</p>
            <Link className="btn" href={`/signup${next}`}>Create an account</Link>
            <Link className="btn plain" href={`/login${next}`}>Sign in</Link>
          </>
        )}
      </main>
    </div>
  );
}
