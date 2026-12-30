import Link from "next/link";
import { redirect } from "next/navigation";
import { Footer } from "@/components/legal";
import { Meters } from "@/components/meters";
import { stateOf, type Line } from "@/lib/budget";
import { currentUser } from "@/lib/session";

const example: Line[] = (
  [["Groceries", 9000, 6420], ["Eating out", 4000, 5150], ["Fuel", 3500, 3080], ["Bills", 6000, 4210]] as const
).map(([name, limit, spent]) => ({
  id: name, name, limit: limit * 100, spent: spent * 100, carried: 0, left: (limit - spent) * 100, state: stateOf(spent, limit),
}));
const rupees = (n: number) => "₹" + (n / 100).toLocaleString("en-IN");

export default async function Home() {
  if (await currentUser()) redirect("/app");
  return (
    <>
      <header className="top">
        <div className="wrap">
          <Link href="/" className="brand">Within</Link>
          <nav aria-label="Account"><Link href="/login">Sign in</Link></nav>
        </div>
      </header>
      <main>
        <div className="hero">
          <div className="wrap">
            <div>
              <h1>Know what’s left before you spend it</h1>
              <p>Set a monthly limit for each kind of spending. Log what you spend. At month end, see which limits held and which didn’t.</p>
              <Link href="/signup" className="btn light">Create an account</Link>
            </div>
            <div className="sheet">
              <Meters lines={example} money={rupees} />
              <p className="small mute" style={{ margin: "14px 0 0" }}>Example month. The upright line is the limit.</p>
            </div>
          </div>
        </div>
        <div className="wrap three">
          <section><h2>Log it in seconds</h2><p>Amount, category, done. Or type a note and the category fills itself in. Bills and pay that repeat are recorded for you.</p></section>
          <section><h2>Review the month</h2><p>See where you went over, by how much, and whether it’s a one-off or a habit across six months.</p></section>
          <section><h2>See the whole picture</h2><p>Save towards goals, import your bank statement, track net worth, and share a budget with family and settle up.</p></section>
        </div>
      </main>
      <Footer />
    </>
  );
}
