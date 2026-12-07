import { currentUser } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getIdentity } from "@/lib/auth/identity";

export const metadata: Metadata = { title: "Chats · ThreadLink" };

/**
 * Retains the legacy dashboard entry point while making Chats the account home.
 */
export default async function HomePage() {
  // Defence in depth: proxy.ts already requires a session for this route.
  const identity = await getIdentity();
  if (!identity) redirect("/sign-in");

  const clerkUser = await currentUser();
  if (!clerkUser || clerkUser.id !== identity.clerkUserId) redirect("/sign-in");

  redirect("/dashboard/chats");
}
