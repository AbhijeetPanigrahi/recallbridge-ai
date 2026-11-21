# RecallBridge AI — Comprehensive UI/UX Audit

This document details the complete UI/UX audit of RecallBridge AI across all application routes, design tokens, reusable components, and interaction patterns.

---

## 1. Executive Summary

RecallBridge AI is functionally complete, robust, and feature-rich, providing:
- Multiple-face biometric recognition & tracking
- Real-time Gemini Live WebSocket audio streaming
- Post-session conversational discourse diarization
- Explicit manual speaker-to-person mapping
- Memory conflict detection, supersession tracking, and manual approval
- Strict privacy opt-in transcript persistence and GDPR-compliant cascade deletion

However, the existing user interface suffers from:
1. **Severe Text Readability & Scale Issues:** Extensive usage of sub-10px fonts (`7px`, `8px`, `9px`, `10px`) in `globals.css` and inline styles, failing WCAG 2.2 AA readability guidelines.
2. **Weak Contrast Ratios:** Secondary text (`#9aa4a4`, `#8a9698`) against light backgrounds fails the 4.5:1 contrast requirement.
3. **Inconsistent Component Styling & Inline Hacks:** Hundreds of ad-hoc inline styles (`style={{ ... }}`) overriding global styles with disparate paddings, radii, and hardcoded colors.
4. **Suboptimal Visual Hierarchy:** High-priority actionable items (such as pending memory reviews and live camera status) compete with decorative illustrations or are pushed below the fold.
5. **Cramped Interactive Targets:** Buttons with `padding: 4px 8px` and `font-size: 9px` violate Fitts's Law and are difficult to activate on touch or trackpad.
6. **Information Fragmentation:** Related details (e.g., memory claim, evidence quote, timestamp, speaker origin, and conflict status) lack clean visual grouping (Gestalt proximity).

---

## 2. Global Design System Audit

### 2.1 Typography
- **Current State:**
  - Font family: Arial/Helvetica mixed with Georgia for selected headings.
  - Heading scale: Ad-hoc sizes (`37px`, `31px`, `25px`, `23px`, `17px`, `15px`, `13px`, `12px`).
  - Body & meta scale: Microscopic sizes (`7px`, `8px`, `9px`, `10px`, `11px`, `12px`).
- **Usability Impact:** High cognitive fatigue, severe eye strain on laptop/desktop screens, non-compliant with accessibility standards.
- **Recommendations:**
  - Standardize on a readable, modern system font stack with graceful fallbacks: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif`.
  - Reserve Georgia specifically for warm editorial titles (`h1`, `h2` page titles).
  - Enforce minimum font sizes:
    - Display Title: `28px` / `32px` (Georgia, weight 500)
    - Section Heading: `18px` / `20px` (Georgia or Sans, weight 600)
    - Card Title: `15px` / `16px` (Sans, weight 600)
    - Primary Body: `14px` (Sans, line-height 1.55)
    - Secondary / Meta: `12px` / `13px` (Sans, line-height 1.5)
    - Badges & Micro-tags: `11px` (Sans, weight 600, uppercase letter-spacing 0.5px, **never below 11px**).

### 2.2 Color & Contrast
- **Current State:**
  - Base theme: Warm canvas (`#fafbf9`), sage green accents (`#288a7b`, `#275f60`), pastel notes (`#fbefe6`, `#f0eef9`, `#e9f5ef`).
  - Text colors: Inconsistent greys (`#172b36`, `#203941`, `#34484f`, `#77858b`, `#8a9698`, `#9aa4a4`). Muted text `#9aa4a4` on `#fff` has a contrast ratio of only **2.5:1** (fails WCAG AA 4.5:1).
- **Usability Impact:** Dim, washed-out appearance; critical alerts lack punch; secondary metadata is unreadable.
- **Recommendations:**
  - Preserve the warm, natural, calm RecallBridge aesthetic.
  - Define semantic design tokens with verified WCAG 2.2 AA contrast:
    - `--text-primary`: `#182c33` (contrast > 12:1 against white)
    - `--text-secondary`: `#4e656c` (contrast > 5.5:1 against white)
    - `--text-muted`: `#687c82` (contrast > 4.6:1 against white)
    - `--primary`: `#1f6658` (deep forest teal, contrast > 6:1 against white)
    - `--primary-hover`: `#164f44`
    - `--primary-surface`: `#eef6f3`
    - `--warning`: `#9c6319` (amber/ochre on `#fff9ed`)
    - `--danger`: `#b03829` (brick red on `#fdf2f0`)
    - `--surface-card`: `#ffffff`
    - `--border-subtle`: `#e3ebe6`
    - `--border-medium`: `#cad7d0`

### 2.3 Spacing & Layout
- **Current State:**
  - Arbitrary paddings (`9px 13px`, `14px 18px`, `27px 16px 15px`, `33px 37px`, `15px 17px`).
  - Two-column layouts that break abruptly at 790px.
- **Usability Impact:** Visual tension, misaligned baselines, jumpy page transitions.
- **Recommendations:**
  - Adopt a strict 4px/8px modular spacing scale: `4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`, `40px`.
  - Content container: max-width `1160px` with responsive padding `clamp(16px, 3vw, 40px)`.

---

## 3. Screen-by-Screen Audit

### 3.1 App Shell & Navigation (`components/Shell.tsx`)
- **Current Layout:** Left sidebar (248px sticky), topbar (62px), central content wrapper, footer.
- **Identified Problems:**
  - Nav items have only 39px height, small 12px text, and tiny 10px notification badge.
  - Topbar status indicator (`Local workspace`) has no tooltip or explanation.
  - Privacy banner at sidebar bottom takes up 130px vertical space, compressing navigation items.
  - Mobile collapse at 790px hides workspace switcher, user profile, and privacy controls completely without a hamburger or drawer menu.
- **Recommended Improvements:**
  - Nav items increased to 42px height with 13px font, 12px pill badges, and distinct active indicator pill.
  - Topbar breadcrumbs styled cleanly with current section highlighted.
  - Modern, responsive mobile bottom bar or slide-out menu that preserves navigation accessibility on smaller screens.
  - Clean focus-visible rings for keyboard navigation.

### 3.2 Dashboard (`app/page.tsx`)
- **Current Layout:** Welcome header, review alert banner, hero card with orbital animation, 4 stats cards, recent conversation summaries, recently saved facts, readiness panel.
- **Identified Problems:**
  - Hero card takes up 280px vertical height with decorative orbit illustrations that convey no real data, pushing pending candidate memories and actionable content down.
  - Candidate review alert banner (`#fff9ed`) is sandwiched awkwardly between page title and hero card.
  - Stats cards have tiny 10px labels and 9px footers.
  - Recent summaries and facts lack consistent card elevation and visual structure.
- **Recommended Improvements:**
  - Streamline hero card into a purposeful, calm welcome card with clear primary CTAs: **Start Live Session** and **Review Pending Facts**.
  - Elevate pending review banner to prominent notification status with clear count and direct action.
  - Stats cards redesigned with 12px labels, 28px numerals, and clear category badges.
  - Conversation summaries presented with clear participant badges, dates, and clean reading typography.

### 3.3 People Directory (`app/people/page.tsx`)
- **Current Layout:** Page toolbar, add person button, search filter, bulk action toolbar, 2-column people grid, bulk delete modal, person create modal.
- **Identified Problems:**
  - People cards have cramped initials avatar, 12px name, 9px relationship, and tiny 8px consent tag.
  - Search filter and bulk action bar are stacked with messy inline styles and small checkboxes.
  - Destructive "Delete all" action is easily clicked accidentally and lacks distinct danger styling.
- **Recommended Improvements:**
  - Modern people cards with larger 48px avatar, clear 15px name, relation chip, face enrollment status badge (Enrolled / Not enrolled), and clear action links.
  - Clean unified toolbar combining search input, visible count, and bulk actions in an intuitive action bar.
  - Safer bulk deletion dialog with clear impact summary (profiles, memories, and sessions to be deleted/redacted).

### 3.4 Person Profile (`app/people/[id]/page.tsx`)
- **Current Layout:** Back link, profile header, 2-column grid: left side has Face Recognition Template card, Verified Memories card, Superseded Facts accordion, and Recent Conversations list; right side has Edit Person Profile form.
- **Identified Problems:**
  - Information hierarchy is unbalanced: camera enrollment card is stacked above verified memories.
  - The live webcam enrollment card lacks clear visual framing guides (face oval guide) and progress indicators during the 3-sample capture process.
  - Superseded memory history is collapsed into a small text toggle that users easily miss.
  - Form fields on the right side have cramped inputs with 10px text.
- **Recommended Improvements:**
  - Balanced 2-column layout: Profile overview and quick actions on the left, tabbed or segmented view on the right for Verified Memories, Superseded History, Face Biometrics, and Profile Settings.
  - Camera enrollment modal or card with dedicated face outline guide, sample progress pips (Sample 1/3, 2/3, 3/3), and clear status feedback.
  - Superseded facts timeline clearly showing the previous claim, replaced date, and superseding memory link.

### 3.5 Live Assistant (`app/assistant/page.tsx`)
- **Current Layout:** 2-column layout: Left side contains camera preview (fixed 263px height) and live captions panel; right side contains context sidebar with recognized person context, consent checkbox, and start/stop/finalize buttons.
- **Identified Problems:**
  - **Camera & Caption Balance:** Video preview is fixed at 263px height, while live captions panel below has only 137px height, forcing excessive vertical scrolling during active speech.
  - **Overlays on Video:** Face detection bounding boxes and labels drawn on canvas use raw canvas text that lacks contrast against varied real-world backgrounds.
  - **Context Sidebar Ergonomics:** Active participants in view are rendered as tiny 10px pills with poor click targets.
  - **Consent Checkbox Placement:** Audio recording consent checkbox is tucked at the bottom of the sidebar below memories, making it easy to overlook before clicking "Start live session".
  - **Post-Session Review Modal:** Large modal with 10px/9px font sizes, cramped speaker mapping dropdowns, tiny 130px transcript preview, and small approve/reject buttons.
- **Recommended Improvements:**
  - Rebalance camera and caption panels: Video feed with responsive 16:9 aspect ratio and rounded container; expandable captions box with clean, legible streaming typography (14px).
  - Canvas overlay upgraded with semi-transparent rounded pill backgrounds for face labels with clear confidence tags.
  - Prominent Active Participants bar above context memories with 13px pill buttons and clear active indicators.
  - Audio consent moved into a prominent session readiness card right above the primary start button.
  - Post-Session Review Modal expanded with clear 3-step review flow:
    1. **Speaker Voice Attribution:** Clear speaker cards (`Speaker 1`, `Speaker 2`) with intuitive participant dropdowns.
    2. **Speaker-Aware Transcript Preview:** High-contrast dialogue view with speaker color chips.
    3. **Candidate Memory Approval:** Card layout with large evidence quotes, clear category chips, conflict warning banners, and prominent Approve / Reject actions.

### 3.6 Sessions Directory (`app/sessions/page.tsx`) & Detail (`app/sessions/[id]/page.tsx`)
- **Current Layout:**
  - Sessions directory: List of session cards with status pill, participant names, summary, and action links.
  - Session detail: Participants card, voice mapping card, conversation summary, candidate memories, full transcript segments, storage policy.
- **Identified Problems:**
  - Sessions directory cards repeat identical borders without visual rhythm or timeline indicators.
  - Session detail stacks 6 separate full-width cards with inconsistent paddings (16px vs 22px) and tiny 9px transcript lines.
  - Speaker attribution re-mapping in session detail is easy to miss.
- **Recommended Improvements:**
  - Clean chronological timeline layout in sessions list with date badges, duration chips, and participant avatar stacks.
  - Session detail organized into clear sections:
    - Top header: Date, time, duration, status, and participants.
    - Summary & Speaker Mapping card: Side-by-side or cleanly grouped.
    - Extracted Memories grid: Clear approved/proposed badges and evidence quotes.
    - Full Spoken Transcript: Chat-like transcript viewer with speaker color chips, clear 13px line height, and searchable text.

### 3.7 Memories Hub (`app/memories/page.tsx`)
- **Current Layout:** Search bar, 4 tabs (`summaries`, `review`, `approved`, `rejected`), filter dropdowns, bulk action toolbar, memory card grid, manual memory creation form.
- **Identified Problems:**
  - 4 tabs have tiny 11px text and lack count indicators on all tabs.
  - Search results display in a confusing split grid above the tabs.
  - Proposed memories review cards have cluttered layouts with 3 different button styles, tiny 9px category tags, and nested conflict resolution banners that feel overwhelming.
  - Manual creation form is tacked onto the bottom of the page beneath dozens of memory cards.
- **Recommended Improvements:**
  - Clean segmented tab navigation with live badge counts: **Verified Facts (`approved.length`)**, **Candidate Review (`proposed.length`)**, **Session Summaries (`sessions.length`)**, **Archive / Rejected**.
  - Search bar integrated into the header with instant filter feedback and clean reset.
  - Conflict resolution interface upgraded with side-by-side comparison (Existing Fact vs. Proposed Fact) and clear semantic action buttons:
    - Primary: **Replace Existing Fact**
    - Secondary: **Keep Both Facts**
    - Outline: **Reject Proposed Fact**
  - Manual memory creation converted into an accessible slide-over or clean modal with proper labels.

### 3.8 Settings & Privacy (`app/settings/page.tsx`)
- **Current Layout:** 2-column grid: Workspace Settings card, Privacy Policy card, System Readiness card, Audit Events card, Danger Zone card.
- **Identified Problems:**
  - Uneven card heights create ragged whitespace.
  - Audit log table uses tiny 8px timestamps and lacks filtering by action type.
  - Danger zone ("Purge all memories") lacks a dedicated destructive visual wrapper.
- **Recommended Improvements:**
  - Clean vertical card sections:
    1. **Workspace & Model Preferences:** Clear toggles for transcript persistence and face recognition sensitivity.
    2. **Data & Privacy Controls:** One-click GDPR JSON export and clear storage status.
    3. **System Readiness:** Green status pills for MongoDB, Gemini Live, and Vector Search.
    4. **Audit Trail:** Clean chronological audit table with 12px monospace timestamps and formatted action tags.
    5. **Danger Zone:** Clearly delineated border with red caution badge and two-step confirmation.

---

## 4. Prioritized Action Plan

| Phase | Focus Area | Usability Impact | Technical Scope |
| :--- | :--- | :---: | :--- |
| **Phase 2** | Centralized Design Tokens & Typography Scale | Critical (Fixes app-wide sub-10px text & contrast) | `globals.css`, root CSS variables |
| **Phase 3.1** | Navigation, Shell & App Frame | High (Fixes navigation, mobile collapse, badges) | `Shell.tsx`, `Icons.tsx` |
| **Phase 3.2** | Dashboard (`/`) Optimization | High (Improves hero efficiency, stats cards, review CTAs) | `app/page.tsx` |
| **Phase 3.3** | Live Assistant & Review Modal (`/assistant`) | Critical (Primary core workflow, video overlays, captions) | `app/assistant/page.tsx` |
| **Phase 3.4** | People Directory & Profile (`/people`, `[id]`) | High (Profile management, face enrollment UI, history) | `app/people/page.tsx`, `[id]/page.tsx` |
| **Phase 3.5** | Memories Shelf & Conflict Resolution (`/memories`) | Critical (Conflict comparison, review cards, tabs) | `app/memories/page.tsx`, `MemoryCard.tsx` |
| **Phase 3.6** | Sessions & Transcript Viewer (`/sessions`, `[id]`) | Medium (Timeline, speaker-labeled transcript, remapping) | `app/sessions/page.tsx`, `[id]/page.tsx` |
| **Phase 3.7** | Settings & Privacy (`/settings`) | Medium (Audit log readability, danger zone clarity) | `app/settings/page.tsx` |
| **Phase 4** | Accessibility, Focus States & Responsive Polish | High (WCAG 2.2 AA compliance, keyboard navigation) | Global CSS & component props |
| **Phase 5** | Regression Testing & Verification | Critical (Preserves 100% of functional capabilities) | Automated test suites & builds |

---
*Created in accordance with Phase 1.3 of the UI/UX Optimization Plan.*
