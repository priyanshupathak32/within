import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page stack">
      <h1>That page doesn’t exist</h1>
      <p>The link may be old or mistyped.</p>
      <p><Link href="/" className="btn">Go to the start page</Link></p>
    </main>
  );
}
