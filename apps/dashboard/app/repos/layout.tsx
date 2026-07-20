import { auth } from "@/auth";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

export default async function ReposLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  const session = await auth();
  if (!session?.accessToken) {
    redirect("/login?callbackUrl=/repos");
  }
  return children;
}
