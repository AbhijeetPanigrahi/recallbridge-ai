# RecallBridge AI — Phase 2: Reliability, Privacy and Feature Gap Audit

**Date of Audit:** October 30, 2026  
**Status:** Complete  
**Scope:** Frontend (`apps/web`), Backend (`apps/api`), Data Persistence (`apps/api/data`), Models, Integrations, and Tests  
**Target Specification:** `RECALLBRIDGE_MASTER_SPEC.md` and `docs/PRIVACY_AND_SAFETY.md`

---

## 1. Feature Inventory & Implementation Status

| Capability / Feature Area | Master Spec Requirement | Status | Evidence & Supporting Files |
| :--- | :--- | :--- | :--- |
| **Person Profile & Consent** | Explicit consent affirmed before creation; revocation clears face templates | **Implemented** | `apps/api/app/main.py:127-156`, `apps/web/src/components/PersonModal.tsx:19-35` |
| **Webcam Face Enrollment** | Client-side 3+ sample extraction; no raw images sent to server | **Implemented** | `apps/web/src/lib/faceRecognition.ts:63-100`, `apps/web/src/app/people/[id]/page.tsx:72-136` |
| **Webcam Face Recognition** | Real-time browser-local matching with ambiguity margin & cooldown | **Implemented** | `apps/web/src/lib/faceRecognition.ts:103-196`, `apps/web/src/app/assistant/page.tsx:130-176` |
| **Unknown Face Fallback** | Reminders strictly withheld on unknown or ambiguous face | **Implemented** | `apps/web/src/lib/faceRecognition.ts:155-177`, `apps/web/src/app/assistant/page.tsx:167-172` |
| **Live Audio Streaming** | 16 kHz mono PCM chunks relayed to Gemini Live via secure WebSocket | **Implemented** | `apps/api/app/main.py:786-896`, `apps/web/src/app/assistant/page.tsx:20-43,303-350` |
| **Live Captions (Interim & Final)** | Distinct visual rendering of interim vs. finalized text | **Implemented** | `apps/web/src/app/assistant/page.tsx:353-363,530-565` |
| **Speaker Diarization** | Distinguish between speakers in conversation | **Missing** | Gemini Live does not support diarization; no batch diarization endpoint exists. `apps/web/src/app/assistant/page.tsx:249` hardcodes `speaker_label: ''`. |
| **Speaker-to-Face Mapping** | Map speaking turns to enrolled person without assuming face = speaker | **Simulated / Flawed** | `apps/api/app/main.py:587,603` automatically attributes claims to the single visible participant if Gemini omits `person_name_mentioned`. |
| **Session Finalization & Summarization** | Gemini extracts summary + candidate facts with exact quote verification | **Implemented** | `apps/api/app/main.py:526-653`, `apps/api/app/services/gemini_service.py:16-79` |
| **Transcript Persistence Control** | Transcripts ephemeral by default; saved ONLY with explicit opt-in | **Violation (Critical)** | `apps/api/app/main.py:553-561` unconditionally saves all `transcript_segments` into persistent store upon finalization, ignoring `save_full_transcript_by_default`. |
| **Fact Evidence Verification** | Normalized quote verification against transcript | **Implemented** | `apps/api/app/main.py:576-601`, `apps/api/tests/test_basic.py:21-29` |
| **Memory Review Workflow** | Extracted facts remain `proposed` until explicit approval/rejection | **Implemented** | `apps/api/app/main.py:616`, `apps/web/src/app/memories/page.tsx:165-220` |
| **Memory Contradiction Detection** | Flag conflicting or superseded facts between past and new memories | **Missing** | No conflict detection logic exists in `apps/api/app/main.py` or prompts. |
| **Contextual Reminders** | Only `approved` memories surfaced during live sessions | **Implemented** | `apps/api/app/main.py:439`, `apps/web/src/app/assistant/page.tsx:628-645` |
| **Semantic Vector Search** | MongoDB Atlas Vector Search with `gemini-embedding-001` | **Simulated / Fallback** | `apps/api/app/main.py:249-300` uses keyword matching fallback only; Atlas Vector Search integration is not wired. |
| **Data Export (Portability)** | Non-biometric JSON export for privacy compliance | **Implemented** | `apps/api/app/main.py:727-758`, `apps/web/src/app/settings/page.tsx:75-92` |
| **Audit Logging** | Immutable state-change logging without transcript content | **Partial** | `apps/api/app/main.py:230-238,634-644`; however, line 599 logs evidence quotes to console warning logs. |
| **User Authentication & Multi-Tenancy** | Scoped authorization, signed sessions, caregiver roles | **Missing (Dev Only)** | Hardcoded `workspace_id="local-dev"`. Blocked from production startup (`store.py:30-31`). |

---

## 2. In-Depth Audit Findings by Domain

### Audit A: Privacy and Consent

#### 1. Microphone and Camera Permission Invocations
- **Runtime Verification:** Media devices (`navigator.mediaDevices.getUserMedia`) are never invoked on initial page load or route transition.
- **Evidence:**
  - Camera access in `AssistantPage` is gated behind the explicit `startCamera()` function triggered only when clicking the **"Start camera"** button (`apps/web/src/app/assistant/page.tsx:131,480`).
  - Microphone access is gated behind `startLiveSession()`, requiring the `consented` state to be `true` (`apps/web/src/app/assistant/page.tsx:271,676`).
  - Face enrollment in `PersonDetailPage` requires clicking **"Enroll face with camera"** (`apps/web/src/app/people/[id]/page.tsx:72,282`).
- **Media Cleanup:** All media tracks (`getTracks().forEach(t => t.stop())`) are properly closed on unmount, cancel, or stop button clicks (`apps/web/src/app/assistant/page.tsx:119,190`).

#### 2. Visible Recording Indicators & Stop Controls
- **Runtime Verification:** While listening, the UI displays a pulsating red orb (`recording-orb`), an uppercase state badge (`LISTENING`), and an unobstructed **"Stop live session"** button (`apps/web/src/app/assistant/page.tsx:409,664`).
- **Stop Latency:** When stopping, the client sends `{"type": "stop"}` over the WebSocket, instructs the backend to signal `audio_stream_end=True` to Gemini, releases the audio context, and calls `/api/sessions/{id}/stop` (`apps/web/src/app/assistant/page.tsx:211-229`).

#### 3. Ephemeral Sessions vs. Transcript Persistence (CRITICAL FINDING)
- **Specification Requirement (`RECALLBRIDGE_MASTER_SPEC.md:141-145`):**
  > *"Default: do not store raw audio. Full transcript persistence must be a clear, separate option; do not save it silently. The user can choose to: 1. Discard the session and its transcript... 2. Save a session summary and proposed facts only. 3. Save selected transcript excerpts or the full transcript, after seeing the privacy explanation."*
- **Discrepancy Discovered in Code:**
  In `apps/api/app/main.py` lines 553–561:
  ```python
  # Save transcript segments
  for idx, seg in enumerate(body.transcript_segments):
      seg_doc = {
          "id": str(uuid4()),
          "session_id": session_id,
          "workspace_id": "local-dev",
          "index": idx,
          **seg.model_dump(),
      }
      await store.save_doc("transcript_segments", seg_doc)
  ...
  session["transcript_saved"] = True
  ```
  **Severity: HIGH (Privacy Policy Violation).**
  Session finalization currently writes every spoken transcript line into the database and marks `session["transcript_saved"] = True` unconditionally. The workspace setting `save_full_transcript_by_default` (which defaults to `False`) is completely ignored by `sessions_finalize`. Furthermore, the finalization request body (`FinalizeInput`) lacks an explicit `save_transcript: bool` opt-in flag.
- **Audio Persistence:** Audio chunks remain strictly in-memory during streaming and are never written to disk or database. This meets the zero audio retention requirement.

#### 4. Logging of Sensitive Transcripts
- **Discrepancy Discovered in Code:**
  `apps/api/app/main.py:599`:
  ```python
  logger.warning("Skipping candidate with unverifiable evidence quote: %s", evidence_quote)
  ```
  **Severity: MEDIUM.**
  When Gemini extracts a candidate fact whose evidence quote does not normalize-match the transcript, the backend logs the unverified transcript text to server console logs. Sensitive conversation text could leak into container/system logs.

#### 5. Data Deletion Scoping
- **Person Deletion (`DELETE /api/people/{id}`):**
  - Removes person record (`apps/api/app/main.py:138`).
  - Cascades deletion of all linked memories where `person_id == id` (`apps/api/app/main.py:141-143`).
  - **Gap:** Does not remove or anonymize participant IDs inside `sessions.participant_person_ids`, leaving orphaned participant references in historic sessions.
- **Session Deletion (`DELETE /api/sessions/{id}`):**
  - Deletes session document, all associated `transcript_segments`, and all linked memories (`apps/api/app/main.py:657-672`). Completely clean.
- **Workspace Memory Purge (`DELETE /api/privacy/memories`):**
  - Successfully iterates and deletes all memories, recording an audit event (`apps/api/app/main.py:767-783`).

---

### Audit B: Speaker Attribution

#### 1. Gemini Live Streaming Limitation
- **Status:** Inherent to Google Gemini Live API.
- **Finding:** Live audio streaming via Gemini Live (`types.LiveConnectConfig(response_modalities=["TEXT"])`) does not provide speaker diarization or voiceprint recognition. All incoming tokens are emitted without speaker IDs.
- **Client Implementation:** The client sends `speaker_label: ''` for all transcript segments (`apps/web/src/app/assistant/page.tsx:249`).

#### 2. Automatic Attribution Flaw (CRITICAL RELIABILITY & PRIVACY ISSUE)
- **Discrepancy Discovered in Code:**
  `apps/api/app/main.py:587,603`:
  ```python
  default_person_id = body.participant_person_ids[0] if len(body.participant_person_ids) == 1 else None
  ...
  mentioned = candidate.get("person_name_mentioned", "")
  person_id = name_to_id.get(mentioned.casefold()) or default_person_id
  ```
  **Severity: HIGH (Attribution Error).**
  If only one participant is enrolled/recognized (e.g., Priya), and during the conversation the user says *"I am allergic to peanuts"*, Gemini may extract the claim *"Allergic to peanuts"* without explicitly stating `"Priya"` in `person_name_mentioned`. Because `len(participant_person_ids) == 1`, the backend falls back to `default_person_id` and assigns the memory directly to Priya.
- **Violation:**
  `RECALLBRIDGE_MASTER_SPEC.md:130-132` explicitly mandates:
  > *"Do not automatically attribute spoken facts to a recognized face... Never claim 'Speaker 1 is Rahul' based only on diarization. If mapping to a person is desired, require explicit manual assignment by the user."*

#### 3. Missing Batch Diarization Workflow
- The master spec envisions an optional post-session batch diarization step where audio can be analyzed for distinct speaker turns (Speaker 1, Speaker 2) and manually mapped by the user. This workflow is currently unimplemented.

---

### Audit C: Face Recognition

#### 1. Model Architecture & Pipeline
- **Runtime Verification:** Face recognition is powered by `@vladmandic/face-api` v1.7.15 running purely in the browser. Weights are hosted locally in `apps/web/public/models/`:
  - `ssd_mobilenetv1_model-weights_manifest.json` (Face Detection)
  - `face_landmark_68_model-weights_manifest.json` (Landmarks)
  - `face_recognition_model-weights_manifest.json` (128-d Feature Descriptors)
- **Zero Video Exfiltration:** Video frames are captured onto an offscreen canvas in browser memory. No base64 frames or video streams are ever transmitted to `/api/` or external servers.

#### 2. Template Enrollment & Quality Constraints
- **Implementation:** The user captures 3 samples. Each sample generates a 128-dimensional Float32 array descriptor (`apps/web/src/app/people/[id]/page.tsx:102-127`).
- **Gaps Identified:**
  - **No Face Quality / Size Check:** `extractFaceDescriptor` calls `detectSingleFace` with `minConfidence: 0.5`. It does not verify bounding box pixel area (e.g., minimum 80x80 px), head tilt angle, or image sharpness.
  - **Multiple Face Blindness:** `detectSingleFace` picks the most confident face in the scene. If another person stands behind the subject during enrollment, their face could inadvertently be sampled if the primary subject turns away.
  - **Duplicate Face Detection:** The backend allows enrolling identical or near-identical descriptors under two different names without warning.

#### 3. Match Distance & Ambiguity Handling
- **Implementation (`apps/web/src/lib/faceRecognition.ts:151-177`):**
  - Minimum Euclidean distance `best.minDistance` is evaluated against configurable `threshold` (default 0.55).
  - Ambiguity Check: `secondBest.minDistance - best.minDistance < ambiguityMargin` (0.05). If two enrolled candidates are within 0.05 distance of each other, the match is marked `is_ambiguous: true` and `person_id` is nulled.
  - Calibrated Confidence Labels:
    - Distance < 0.40: `'high'`
    - Distance 0.40–0.50: `'medium'`
    - Distance 0.50–0.55: `'low'`
    - Distance > 0.55: `'unknown'`
  - Temporal Smoothing: In `AssistantPage`, a candidate ID must be matched consecutively for 3 sampling cycles (1.8s) before the system updates `currentMatch` and fetches memories (`apps/web/src/app/assistant/page.tsx:154-166`).
- **Verification:** Meets master spec requirements for preventing false positive alerts and uncertain identity claims.

---

### Audit D: Memory Reliability

#### 1. Evidence Verification & Grounding
- **Implementation:**
  - Gemini summarization is prompted to return an exact `evidence_quote` (`apps/api/app/prompts.py:48`).
  - `apps/api/app/main.py:576-601` collapses non-alphanumeric characters and whitespace to normalize both the transcript and quote. Candidates lacking an evidence quote or with quotes not found in the transcript are discarded.
- **Verification:** 100% verified. A test in `apps/api/tests/test_basic.py:21-29` proves fabricated claims are blocked.

#### 2. Status Segregation
- Memory records hold `status: "proposed" | "approved" | "rejected"`.
- Endpoints enforce strict segregation:
  - `GET /api/people/{id}/context` queries only `status == "approved"` (`apps/api/app/main.py:439`).
  - `POST /api/memories/search` queries only `status == "approved"` (`apps/api/app/main.py:260`).
  - `GET /api/memories?status=proposed` serves the review queue.
- Verified: Proposed and rejected memories are never leaked to live assistant context.

#### 3. Contradiction & Temporal Obsoletion Gaps
- **Missing Capability:** When an approved memory states *"Alice lives in Seattle"* and a new conversation yields *"Alice moved to Boston"*, the system does not perform conflict resolution. Both memories will be approved and returned together.
- **Recommendation:** Implement a lightweight contradiction detection check during memory review or when generating person context.

---

### Audit E: Backend & Application Security

#### 1. Authentication & Tenant Boundaries
- **Current State:** Single-user local development mode. Hardcoded `workspace_id = "local-dev"`.
- **Safety Safeguard:** `apps/api/app/store.py:30-31` explicitly crashes the server if `app_env == "production"`:
  ```python
  if settings.app_env == "production":
      raise RuntimeError("Production mode is disabled until authentication and workspace authorization are implemented.")
  ```
- **Finding:** Safe for local prototype use, but unusable in shared or deployed environments without JWT/cookie sessions.

#### 2. Endpoint Input Validation
- **Pydantic Validation:** Person, Memory, FaceTemplate, and Session schemas enforce field bounds (`min_length`, `max_length`).
- **Gaps Identified:**
  - `POST /api/memories/search` uses `body: dict` instead of a typed Pydantic model (`apps/api/app/main.py:249`).
  - `POST /api/sessions/{session_id}/finalize` does not limit the maximum length of individual `TranscriptSegment.text`.

#### 3. WebSocket Security
- **Origin Check:** Validates `websocket.headers.get("origin") == settings.web_origin` (`apps/api/app/main.py:789`).
- **Session Validation:** Ensures `session_id` exists, is in `active` state, and has `recording_consent: true` (`apps/api/app/main.py:804-808`).
- **Audio Chunk Guardrails:** Bounded size check (`len(encoded) <= 90000`, `len(audio_bytes) <= 64000`), strict sequence verification (`sequence == last_sequence + 1`), and session duration limit enforcement (`live_session_max_minutes * 60`).

---

### Audit F: Operational Reliability & Error Recovery

| Scenario | Tested Behavior | Status | Evidence |
| :--- | :--- | :--- | :--- |
| **Missing GEMINI_API_KEY** | `/api/health` reports `not_configured`. Finalize returns 503 `PROVIDER_UNAVAILABLE`. WebSocket rejects connection with code 1013. | **Graceful Failure** | `apps/api/app/main.py:537,794` |
| **Microphone Permission Denied** | Catches `NotAllowedError`, displays "Microphone permission denied", cancels session setup. | **Graceful Failure** | `apps/web/src/app/assistant/page.tsx:388-393` |
| **Camera Permission Denied** | Catches `NotAllowedError`, displays "Camera permission denied", leaves assistant operational. | **Graceful Failure** | `apps/web/src/app/assistant/page.tsx:178-183` |
| **WebSocket Mid-Session Drop** | Client `socket.onclose` releases audio hardware, sets status to `stopped`, preserves received captions. | **Graceful Failure** | `apps/web/src/app/assistant/page.tsx:376-382` |
| **Duplicate Finalization** | Second call to finalize returns HTTP 409 `ALREADY_FINALIZED`. | **Prevented** | `apps/api/app/main.py:533-534` |
| **Empty Transcript Finalization** | Submitting empty segments returns HTTP 422 `EMPTY_TRANSCRIPT`. | **Prevented** | `apps/api/app/main.py:541-542` |
| **Gemini JSON Parse Failure** | Cleans code fences; if unparseable, raises 502 `SUMMARIZATION_FAILED` and sets `summary_status = "failed"`. | **Handled** | `apps/api/app/services/gemini_service.py:59-70` |

---

## 3. Severity Matrix of Identified Issues

| ID | Issue Description | Area | Severity | Impact |
| :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | Full transcript segments unconditionally saved to database upon finalization, ignoring default privacy preference. | Privacy | **HIGH** | Spoken conversations persisted without explicit opt-in. |
| **SEC-02** | Automatic attribution of unassigned claims to single visible participant. | Attribution | **HIGH** | User's spoken words attributed to another person's memory profile. |
| **SEC-03** | Server log prints unverified evidence quote strings upon normalization failure. | Privacy | **MEDIUM** | Conversation fragments leak into operational logs. |
| **SEC-04** | Face enrollment accepts low-resolution or multi-person frames without quality checks. | Biometrics | **MEDIUM** | Inconsistent match reliability under poor lighting or crowds. |
| **SEC-05** | Lack of contradictory memory detection between existing facts and new proposals. | Reliability | **MEDIUM** | Outdated or conflicting facts coexist in approved shelf. |
| **SEC-06** | `POST /api/memories/search` takes untyped `dict` instead of Pydantic model. | Security | **LOW** | Potential for malformed query payloads. |
| **SEC-07** | Deleting a person leaves orphaned IDs in `sessions.participant_person_ids`. | Data Integrity| **LOW** | Minor metadata reference inconsistency. |

---

## 4. Conclusion & Recommended Next Step
The core RecallBridge AI prototype demonstrates a clean, responsive, and robust baseline. However, before expanding to optional Phase 2 features (like Odia translation, batch diarization, or Atlas vector integration), **SEC-01 (Transcript Persistence Control)**, **SEC-02 (Speaker Attribution Guardrail)**, and **SEC-03 (Sensitive Log Sanitization)** must be resolved in accordance with the product safety specification.
