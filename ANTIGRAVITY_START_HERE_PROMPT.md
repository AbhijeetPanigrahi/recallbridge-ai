# Start Here — Coding Agent Prompt for RecallBridge AI

You are the implementation agent for **RecallBridge AI**, an AI Personal Memory Assistant prototype for the TCS Xplore Zeta Innovate hackathon.

**First open and read `RECALLBRIDGE_MASTER_SPEC.md` completely. It is the source of truth.** Then inspect the existing repository and any repository-specific instructions. Do not ask me to restate requirements contained in the spec.

Your job is to implement the working app, not merely provide an architecture or plan.

## Mandatory execution rules
1. Preserve useful existing code. Inspect before modifying.
2. Create/update `TASKS.md`, `IMPLEMENTATION_LOG.md`, `DECISIONS.md`, and the documentation required by the master spec.
3. Work in phases and verify each phase with actual commands. Fix failed checks when possible; do not claim success without running a check.
4. Build a complete, coherent vertical slice early: enrolled people → actual browser face matching → approved memory context → real live captions → proposed memories → approve/edit/reject → semantic/keyword search with sources → deletion.
5. Do not create fake successful API responses. If credentials are missing, build the integration and show actionable setup errors. Any sample or mock content must be visibly marked `DEMO DATA`.
6. Keep all secrets server-side. Enforce authentication/workspace authorization on every protected route and WebSocket. Do not trust client-provided workspace IDs.
7. Consent before face enrollment, recording, transcription, or post-session audio upload. No raw audio storage by default. Stop camera/microphone tracks when stopped or unmounted.
8. Handle low-confidence/unknown faces safely; no personal context for unknown or ambiguous identities. Never present an uncalibrated match score as a probability.
9. Gemini Live transcription does not support speaker diarization according to its current live-transcription documentation. Implement true live captions; provide optional consented post-session diarization via the batch endpoint and never equate diarization labels with known identities.
10. Only approved memories may be retrieved as known facts. Transcript-derived facts must have a backend-verified supporting quote and source date/session. LLM output always starts as proposed.
11. Keep model/API identifiers configurable and verify current official docs and model licences while implementing. Keep face recognition behind a provider adapter.
12. Continue through all phases without pausing for routine confirmation. If an API key or cloud account is missing, finish the rest of the app, test with mocks in automated tests only, and give exact steps to configure the real integration.

## Required first actions
- Inspect the repository, package managers, runtime versions, existing code, tests, and build scripts.
- Summarize the existing state in `IMPLEMENTATION_LOG.md`.
- Establish or adapt the monorepo with Next.js/TypeScript frontend and FastAPI/Python backend.
- Implement `/api/health`, environment validation, a coherent UI shell, and the people/memory/session domain models.
- Follow the phase order in `RECALLBRIDGE_MASTER_SPEC.md` and update the task log as you go.

## Completion report
At the end, report:
- Features that genuinely work end-to-end.
- Exact commands to run frontend/backend.
- Environment variables and external accounts/API keys still required.
- Checks/tests executed and real outcomes.
- Known bugs and unfinished requirements.
- A 3–5 minute demo walkthrough.

Do not claim medical validation, universal language support, guaranteed face accuracy, or real-time diarization. Prioritize a functioning, trustworthy prototype over an expansive but brittle feature list.
