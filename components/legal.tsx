import Link from "next/link";

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap row small">
        <span>Within</span>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </div>
    </footer>
  );
}

/** A plain page of text, readable signed in or out. */
export function Legal({ title, intro, children }: { title: string; intro: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <header className="top"><div className="wrap"><Link href="/" className="brand">Within</Link></div></header>
      <main className="page legal">
        <h1>{title}</h1>
        {intro}
        {children}
      </main>
      <Footer />
    </>
  );
}
