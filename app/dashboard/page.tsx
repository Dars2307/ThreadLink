import { ArrowUpRight, Bot, FolderKanban, MessageSquare, Plus, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { OnboardingCard } from "@/components/dashboard/onboarding";
import { LoadError, Shell } from "@/components/dashboard/shell";
import { Badge, Card, CardTitle } from "@/components/ui";
import { profileHealth } from "@/lib/dashboard/agents";
import { loadChats } from "@/lib/dashboard/chats-data";
import { loadAccount, loadProjectChoices, loadProviders } from "@/lib/dashboard/data";
import { chatNav } from "@/lib/dashboard/nav";
import { onboarding } from "@/lib/dashboard/onboarding";
import { providerDisplay } from "@/lib/dashboard/providers-display";
import { healthFreshness } from "@/lib/dashboard/timeline";

export const metadata: Metadata = { title: "Home · ThreadLink" };

export default async function HomePage() {
  const [account, chats, projects, providers] = await Promise.all([
    loadAccount(),
    loadChats(),
    loadProjectChoices(),
    loadProviders(),
  ]);
  if (!account || !chats) return <LoadError what="your workspace" />;

  const nav = chatNav(chats);
  const projectChoices = (projects ?? [])
    .filter((project) => !project.archived)
    .map((project) => ({ key: project.roomId, name: project.name, id: project.roomId }));
  const readyAgents = (providers?.profiles ?? [])
    .filter((profile) => {
      const health = profileHealth(profile);
      return healthFreshness(health.health, health.checkedAt, account.now).state === "ready";
    })
    .map((profile) => providerDisplay(profile.provider).name);
  const firstRun = onboarding({
    chats: chats.length,
    readyAgents,
    detectedAgents: (providers?.profiles ?? []).filter(
      (profile) => profile.detected.installed === true || profile.detectedAt,
    ).length,
  });
  const recent = [...nav.pinned, ...nav.recent]
    .filter((chat, index, all) => all.findIndex((item) => item.href === chat.href) === index)
    .slice(0, 5);
  const working = recent.filter((chat) => chat.working).length;

  return (
    <Shell>
      <section className="tl-home-command" aria-labelledby="home-title">
        <div className="tl-home-command-light" aria-hidden />
        <div className="relative z-10 flex flex-col gap-8">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-start">
            <div>
              <p className="tl-home-eyebrow"><Sparkles aria-hidden className="size-3.5" /> THREADLINK CONTROL</p>
              <h1 id="home-title" className="mt-3 text-3xl font-semibold tracking-[-0.045em] sm:text-5xl">Your work, in motion.</h1>
              <p className="tl-home-command-copy mt-3 max-w-lg text-sm leading-relaxed sm:text-base">See what needs your attention, pick up a conversation, or start new work with your agents.</p>
            </div>
            <Link href="/dashboard/new-chat" className="tl-home-command-cta"><Plus aria-hidden className="size-4" /> New chat</Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Link href="/dashboard/chats" className="tl-home-stat"><MessageSquare aria-hidden className="size-4" /><span className="text-2xl font-semibold tracking-tight">{nav.total}</span><span>Open conversations</span><ArrowUpRight aria-hidden className="tl-home-stat-arrow size-4" /></Link>
            <Link href="/dashboard/agents" className="tl-home-stat"><Bot aria-hidden className="size-4" /><span className="text-2xl font-semibold tracking-tight">{readyAgents.length}</span><span>Agents ready</span><ArrowUpRight aria-hidden className="tl-home-stat-arrow size-4" /></Link>
            <Link href="/dashboard/projects" className="tl-home-stat"><FolderKanban aria-hidden className="size-4" /><span className="text-2xl font-semibold tracking-tight">{projects?.length ?? 0}</span><span>{working ? `${working} working now` : "Projects connected"}</span><ArrowUpRight aria-hidden className="tl-home-stat-arrow size-4" /></Link>
          </div>
        </div>
      </section>

      <OnboardingCard model={firstRun} projects={projectChoices} />

      <div className="grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
        <Card labelledBy="home-recent-title" className="tl-home-recent">
          <CardTitle id="home-recent-title" action={<Link href="/dashboard/chats" className="text-accent text-sm">View all</Link>}>Recent work</CardTitle>
          {recent.length ? (
            <ul className="flex flex-col">
              {recent.map((chat) => (
                <li key={chat.key} className="border-border border-b last:border-0">
                  <Link href={chat.href} className="tl-home-recent-row">
                    <span className="tl-home-recent-mark"><MessageSquare aria-hidden className="size-4" /></span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{chat.name}</span><span className="text-subtle mt-0.5 block text-xs">{chat.modeBadge} mode</span></span>
                    {chat.needsAttention ? <Badge tone="warning">Needs you</Badge> : null}
                    {chat.working ? <Badge tone="accent">Working</Badge> : null}
                    <ArrowUpRight aria-hidden className="text-subtle size-4" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="tl-home-empty"><MessageSquare aria-hidden className="size-5" /><p className="font-medium">No conversations yet</p><p>Start one to bring your agents and project context together.</p><Link href="/dashboard/new-chat" className="text-accent text-sm font-medium">Create a chat</Link></div>
          )}
        </Card>
        <Card labelledBy="home-actions-title" className="tl-home-actions">
          <CardTitle id="home-actions-title">Start here</CardTitle>
          <div className="flex flex-col gap-2">
            <Link href="/dashboard/new-chat" className="tl-home-action"><Plus aria-hidden className="size-4" /><span>Start a new chat</span><ArrowUpRight aria-hidden className="size-4" /></Link>
            <Link href="/dashboard/agents" className="tl-home-action"><Bot aria-hidden className="size-4" /><span>Check your agents</span><ArrowUpRight aria-hidden className="size-4" /></Link>
            <Link href="/dashboard/projects" className="tl-home-action"><FolderKanban aria-hidden className="size-4" /><span>Browse projects</span><ArrowUpRight aria-hidden className="size-4" /></Link>
          </div>
        </Card>
      </div>
    </Shell>
  );
}
