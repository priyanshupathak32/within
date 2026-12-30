import { after } from "next/server";

/** Runs once the reply has gone out, so it never slows anyone down or shows in the timing. */
export function later(job: () => Promise<void>) {
  try {
    after(job);
  } catch {
    void job(); // Outside a Next request, as in tests.
  }
}
