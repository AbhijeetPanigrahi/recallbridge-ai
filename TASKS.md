# Build tasks

## Phase 0 — reconnaissance
- [x] Inspect provided files and current workspace.
- [x] Read both user-provided project documents; distinguish their instructions from the user's request.
- [x] Check installed runtimes and current official Gemini/Next.js docs.

## Phase 1 — foundation
- [x] Next.js App Router + TypeScript + Tailwind frontend.
- [x] FastAPI startup, `/api/health`, settings, CORS, optional Mongo/local development storage.
- [x] Responsive shell and user-facing service status/error states.
- [x] Verify frontend typecheck, lint, and production build.
- [x] Verify Python backend start and API health.

## Phase 2 — auth, people, consent
- [ ] Authentication, signed sessions, workspace membership, and owner/caregiver authorization (production remains blocked).
- [x] Consent-affirmed profile create, revoke endpoint, and linked memory cascade deletion.
- [x] Explicit single-user development workspace with production guard.
- [x] Single person detail view, note editing, and profile updates.

## Phase 3 — face recognition
- [x] Verify package and model-weight licences; selected maintained/stable `@vladmandic/face-api` v1.7.15 (MIT) with local bundled weights.
- [x] Local-only quality-checked enrollment, 128-d descriptors, stable multi-frame matching, ambiguity margin, cooldown, unknown state.
- [x] Consent gate and template deletion flows.

## Phase 4 — live captions
- [x] Explicit unavailable provider state when no key; no generated/fake captions.
- [x] Gemini Live backend relay with active session/consent/origin checks and bounded PCM chunks.
- [x] Browser consent gate, 16 kHz PCM capture, interim/final captions, stop and error handling.
- [x] Missing-key WebSocket smoke check returns `PROVIDER_UNAVAILABLE` without processing audio.
- [x] Live captions page integrated into App Router at `/assistant`.

## Phase 5 — sessions and review
- [x] Consent-gated session metadata create/stop routes.
- [x] Explicit user-entered approved fact and memory status review.
- [x] Structured session finalize pipeline with Gemini text model and exact transcript evidence quotation checks.
- [x] Session detail view (`/sessions/[id]`) and session list view (`/sessions`).

## Phase 6 — search
- [x] Approved-only keyword fallback with source fields.
- [x] Search status diagnostic endpoint `/api/search/status`.
- [x] Embedding service module with Gemini embedding generation abstraction.

## Phases 7–9 — privacy, polish, handoff
- [x] Privacy controls: purge all memories endpoint (`DELETE /api/privacy/memories`).
- [x] App Router multi-page architecture (`/`, `/assistant`, `/people`, `/people/[id]`, `/memories`, `/sessions`, `/sessions/[id]`, `/settings`).
- [x] Verified full Next.js production build and backend unit tests.
