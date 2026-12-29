"use client";

export default function ErrorPage() {
  return (
    <main className="page stack">
      <h1>This page didn’t load</h1>
      <p>Your saved data is not affected.</p>
      <p><button className="btn" onClick={() => location.reload()}>Try again</button></p>
    </main>
  );
}
