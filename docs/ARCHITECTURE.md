# Architecture

```mermaid
flowchart LR
  Browser[Next.js browser UI] -->|JSON over localhost| API[FastAPI API]
  API -->|local development only| JSON[(Ignored local JSON file)]
  API -->|optional configured URI| Mongo[(MongoDB Atlas)]
  API -->|optional configured key| Gemini[Gemini Live transcription]
  Browser -. future local frame processing .-> Face[Browser face model]
```

## Current boundaries

The browser requests API health, people, memories, search, and session metadata. The API exposes a fixed local development workspace; it is not multi-user safe and cannot start in production mode. With no MongoDB URI and `DEMO_MODE=true`, records are stored in an ignored JSON file. With MongoDB configured, the same fixed local workspace is stored in the database. Keyword search enforces approved-only filtering server-side.

The frontend never receives Gemini credentials. The browser can capture microphone audio only after consent and an API readiness check. It down-samples to mono 16 kHz PCM and streams bounded chunks to `/ws/transcription`; FastAPI verifies the active consented session and origin, relays audio through the server-side Gemini key, and returns interim/final captions. Audio and transcript content are not persisted. Without a Gemini key, the server returns `PROVIDER_UNAVAILABLE` and closes the socket. Camera and face model integration are not wired; embeddings are not wired.

## Planned data flows

```mermaid
sequenceDiagram
  participant U as User
  participant B as Browser
  participant A as FastAPI
  participant M as MongoDB
  U->>B: Confirm profile or recording consent
  B->>A: Create profile or session
  A->>M: Store in fixed development workspace
  Note over B: Future: video frames stay browser-local
  Note over A,M: Future: only approved facts are searchable
```

```mermaid
sequenceDiagram
  participant U as User
  participant B as Browser
  participant A as FastAPI
  participant G as Gemini Live
  U->>B: Explicitly start with recording notice
  B-->>A: Consent-gated bounded PCM chunks
  A-->>G: Server-side relay using backend key
  G-->>A: Interim and final caption events
  A-->>B: Captions in temporary browser state
  Note over B,G: No audio saved by default; diarization is not live
```

```mermaid
sequenceDiagram
  participant U as User
  participant B as Browser
  participant A as FastAPI
  U->>B: Review a proposed fact
  B->>A: Approve, edit, or reject
  A->>A: Verify source evidence (future finalize workflow)
  A-->>B: Store approval state and provenance
  B->>A: Search
  A-->>B: Approved-only results with source
```
