# Decisions

## 2026-10-28

- **Fresh monorepo:** The provided workspace had only the two handoff documents, so created the requested Next.js + FastAPI structure.
- **Local development data:** Local JSON persistence is enabled only when `DEMO_MODE=true` and `APP_ENV=development`; optional MongoDB persistence can be configured. Records use a fixed server-side `local-dev` workspace. Because authentication and workspace authorization are not yet implemented, production startup is refused and the API defaults to loopback only.
- **No simulated integrations:** The initial interface may display readiness and unavailable states, but does not fake face matches, live captions, speaker identity, or AI-generated facts.
- **Face model:** Deferred pending verification of currently maintained packages and the separate model-weight licence. No face descriptors are collected or stored in this phase.
- **Gemini APIs:** Current official documentation lists `gemini-3.5-transcribe-live` for live captions and `gemini-3.5-transcribe` for batch transcription/diarization. Keep IDs configurable. Integration remains pending; live diarization is not represented as supported.
- **Embeddings:** Atlas index documentation uses `gemini-embedding-001` with 768 dimensions, one of the current Google recommended sizes. Semantic retrieval is deferred; UI reports keyword fallback.
- **Approval/provenance:** Direct user-entered facts may be saved as approved only via the deliberate Save action. Transcript-derived facts are rejected until the finalize flow can verify exact evidence against a source transcript.
- **Retention:** Raw audio, full transcripts, and biometric data are not collected in this initial phase. Local workspace data is ignored by Git.
