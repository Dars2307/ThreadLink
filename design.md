# ThreadLink interface contract

This file is binding for dashboard work. New interface code must follow it;
when an existing surface conflicts, this file wins unless a product or
accessibility requirement makes that unsafe.

## Product structure

- **Home** (`/dashboard`) is an operational overview: active work, attention,
  agents, projects and recent activity. It is not a chat composer.
- **Chats** (`/dashboard/chats`) is a searchable, filterable conversation
  library. It does not contain the new-chat form.
- **New chat** (`/dashboard/new-chat`) is the only creation flow.
- **Chat detail** is deliberately excluded from this visual refresh. Do not
  change its information hierarchy or composer without a separate brief.

## Sources and implementation choices

- **shadcn/ui:** sidebar composition (header, scrollable groups, footer and
  icon-collapse behaviour); use its accessibility and keyboard conventions.
- **Magic UI:** an adapted Animated Grid Pattern supplies the optional moving
  dot field. It is monochrome and uses no colour gradient.
- **Origin UI:** compact controls, labelled fields, cards and list rows follow
  its copy-and-own Tailwind composition approach.
- **Lucide:** the sole icon set. Icons are 16px in rows and 18px in primary
  actions. Do not introduce emoji or mixed icon families.

Components are implemented locally and adapted to this application so they
work with the existing Next.js, Tailwind v4 and accessibility setup.

## Colour rules

No gradients. Do not use `linear-gradient`, `radial-gradient` or
`conic-gradient` for colour, borders, fills, shadows or masks.

### Light theme

| Token | Value | Use |
| --- | --- | --- |
| canvas | `#F7F7F5` | page background |
| surface | `#FFFFFF` | cards, inputs, sidebar |
| raised | `#F0F0ED` | hover, selected neutral |
| ink | `#111111` | headings and primary text |
| muted | `#686864` | supporting text |
| line | `#D9D9D3` | borders |
| accent | `#111111` | primary actions and selected navigation |

### Dark theme

| Token | Value | Use |
| --- | --- | --- |
| canvas | `#0A0A0A` | page background |
| surface | `#111111` | cards, inputs, sidebar |
| raised | `#1A1A1A` | hover and selected neutral |
| ink | `#F5F5F2` | headings and primary text |
| muted | `#A1A19B` | supporting text |
| line | `#2A2A2A` | borders |
| accent | `#F5F5F2` | primary actions and selected navigation |

Semantic status colours remain reserved for status only: success, warning and
danger. They are never used as decorative accents.

## Surfaces and type

- One opaque background per surface. No frosted glass or multicolour glow.
- Cards: 1px line, 16px radius, one subtle solid shadow only in light mode.
- Sidebar: 16px radius on desktop, a 1px divider, 272px expanded / 68px icon
  collapsed. The active item is a solid inverse pill, never an outline glow.
- Use the existing Geist family. Display heading: 28–40px, 600 weight,
  `-0.035em` tracking. Page labels: 11px uppercase with `0.12em` tracking.
- Spacing uses 4px increments. Dense lists use 8–12px; page sections use
  24px; desktop page padding is 32px.

## Dot field and motion

- A moving dot field may appear only behind Home and non-chat page headers.
- Dots use the current foreground at 8–12% opacity; no blur, glow or gradient.
- Motion is transform/opacity-only, 20–40 seconds, and pauses when the tab is
  hidden. It is disabled under `prefers-reduced-motion`.
- Do not animate primary actions, data values or text.

## Page patterns

- **Home:** concise status strip, two-column command layout, recent activity
  list and quick actions.
- **Chats:** title, search/filter toolbar, then dense conversation rows. Use
  one strong unread marker and status chips only when meaningful.
- **New chat:** clear labelled form, no dashboard metrics.
- **Agents:** a fleet list/grid with provider, status, capability summary and
  next action. Do not hide readiness behind decorative cards.
- **Projects:** practical folder/work summary with current state and recent
  work; actions remain secondary until selected.
- **Notifications:** chronological list with one clear visual priority cue.
- **Settings:** grouped rows and simple controls, not dashboard cards.

## Accessibility and review gate

- Keep the existing landmark labels, links, keyboard interactions and focus
  management intact.
- Selected navigation must remain obvious without colour alone.
- All text/background combinations meet WCAG AA.
- Before publishing, run focused tests, ESLint on changed files,
  `git diff --check`, and a production preview build.
