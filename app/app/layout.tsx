import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { budgetsOf } from "@/lib/budgets";
import { currentUser } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  return <Shell initialUser={user} initialBudgets={await budgetsOf(user.id)}>{children}</Shell>;
}
