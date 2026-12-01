# Smart Dial & Speed Dials (topbar + My Phone) — Contribution Proposal

Two UX upgrades for the web portal's calling experience, spec'd for portal-core:

## 1. Smart dial (type a name, not a number)
One input, two behaviors:
- **Raw digits** → dial as today (unchanged)
- **Letters** → live directory search across name / username / extension;
  arrow keys + Enter to dial; results show name, extension and presence dot
- 16px input (no iOS zoom), keyboard-first, debounced search

## 2. Speed-dial chips
- Up to 8 pinned people rendered as chips beside the dial input (per-user setting)
- Click chip = dial. No new call paths — reuses existing dial actions
- Presence dot on chips: **optional final step**, only if it needs no new polling

## 3. My Phone dialer upgrade
The keypad on the My Phone page should look like a phone, not a form:
- Large rounded keys (~64px) with digit + letters (2 ABC, 3 DEF …)
- Wide primary CALL button, backspace, live number formatting as you type
  (e.g. 012 345 6789 grouping)
- When the typed number matches a directory contact, show the contact name
  above the number
- Dialpad and topbar share one number-entry state
- At 375px the dialpad is the page hero, thumb-sized keys, no sideways scroll

## Hard rules honored
- No new call routing paths, no core table changes
- CSRF + output escaping per existing conventions
- Reuses the directory search endpoint; adds no polling daemons

## Kept out (by design)
Client-specific directory data, external-channel integrations and CRM links
are deployment-side. This spec touches only portal-core UX.
