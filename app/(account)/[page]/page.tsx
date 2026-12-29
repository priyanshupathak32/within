import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { currentUser } from "@/lib/session";

const titles = {
  login: "Sign in", signup: "Create an account", forgot: "Reset password", reset: "New password", verify: "Confirm email",
} as const;
type Props = { params: Promise<{ page: string }>; searchParams: Promise<{ token?: string | string[]; next?: string | string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { page } = await params;
  return { title: Object.hasOwn(titles, page) ? titles[page as keyof typeof titles] : "Page not found" };
}

export default async function AccountPage({ params, searchParams }: Props) {
  const { page } = await params;
  if (!Object.hasOwn(titles, page)) notFound();
  const mode = page as keyof typeof titles;
  const { token, next: asked } = await searchParams;
  // Only ever back to an invitation here, never to an address someone else chose.
  const next = typeof asked === "string" && /^\/join\?token=[\w-]{20,100}$/.test(asked) ? asked : undefined;
  if ((mode === "login" || mode === "signup") && (await currentUser())) redirect(next ?? "/app");
  if (mode !== "reset" && mode !== "verify") return <AuthForm mode={mode} next={next} />;
  return <AuthForm mode={mode} token={typeof token === "string" ? token : ""} />;
}
