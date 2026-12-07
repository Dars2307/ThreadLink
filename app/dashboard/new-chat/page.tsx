import { ArrowUpRight, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { NewChatForm, type Choice } from "@/components/dashboard/chats";
import { LoadError, Shell } from "@/components/dashboard/shell";
import { loadChatGroups, loadChats } from "@/lib/dashboard/chats-data";
import { loadProjectChoices } from "@/lib/dashboard/data";

export const metadata: Metadata = { title: "New chat · ThreadLink" };

export default async function NewChatPage() {
  const [chats, projects, groups] = await Promise.all([
    loadChats(),
    loadProjectChoices(),
    loadChatGroups(),
  ]);
  if (!chats) return <LoadError what="the new chat form" />;
  const projectChoices: Choice[] = (projects ?? []).map((project) => ({
    key: project.roomId,
    name: project.name,
    id: project.roomId,
  }));
  const groupChoices: Choice[] = (groups ?? []).map((group) => ({
    key: group.groupId,
    name: group.name,
    id: group.groupId,
  }));

  return (
    <Shell>
      <section className="tl-new-chat-hero" aria-labelledby="new-chat-title">
        <div className="tl-new-chat-orb" aria-hidden><span /></div>
        <p className="tl-home-eyebrow"><Sparkles aria-hidden className="size-3.5" /> CREATE A CONVERSATION</p>
        <h1 id="new-chat-title" className="mt-3 text-3xl font-semibold tracking-[-0.045em] sm:text-5xl">Start work with your agents.</h1>
        <p className="text-muted mt-3 max-w-xl text-sm leading-relaxed sm:text-base">Give the conversation a clear name, choose where the work belongs, and decide how your agents should collaborate.</p>
      </section>
      <section id="new-chat" className="tl-new-chat-form" aria-label="New chat details">
        <NewChatForm projects={projectChoices} groups={groupChoices} />
      </section>
      <Link href="/dashboard/chats" className="text-subtle hover:text-foreground flex w-fit items-center gap-1.5 text-sm"><ArrowUpRight aria-hidden className="size-4 rotate-[-135deg]" /> Back to chats</Link>
    </Shell>
  );
}
