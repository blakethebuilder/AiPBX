# Team Dashboard Wallboard — Contribution Proposal

A standalone wallboard plugin: live calls, queues, agent presence and WhatsApp
activity on one screen, auto-refreshing every 5 seconds. Designed for the office
TV or a supervisor's second monitor.

## What it shows
- **KPI strip** — active calls, callers waiting in queues, agents available, unread messages
- **Live Calls panel** — every active call with wait time; empty state included
- **Team section** — each extension with name, number and presence
  (AVAILABLE / IN CHAT / IN CALL / OFFLINE with plain-language reason)
- **Live WhatsApp feed** — recent inbound messages with assignment, relative timestamps
- **Live clock + LIVE badge** — updates every 5s, no page reload

## Design notes
- Works on desktop and 375px mobile without sideways scroll (16px inputs)
- Follows the platform's existing design tokens — no new frameworks
- Dark-wallboard friendly: high contrast, glanceable from across the room

## Install
Standard plugin package (same layout as the reference plugins):
1. Drop the plugin folder into `plugins/`
2. Run the reflection installer (creates its own tables — no core schema changes)
3. Grant module permission to the roles that should see it
4. Add `/apps/team-dashboard` to any approved navigation

Version gate: declares `requires_version = 1.82.9` (the handlers it calls —
live calls, active queues — exist from that release).

## Hard rules honored
- No core file edits, no new call routing paths, no new tables beyond the plugin's own
- CSRF on every POST, all output escaped, all queries parameterized
- Presence polling reuses existing platform endpoints — no new daemons

## Screenshots
See `screenshots/` (desktop 1440x900 + mobile 390x844).

## Kept out of this contribution (by design)
This PR intentionally excludes the integrations built on top of the dashboard:
external messaging channel adapters, CRM sync, AI transcription layers. Those
are deployment-specific and live in our private deployment. The wallboard reads
only platform-native data, so it works without them.
