# Multi-Person Conversation & Speaker Attribution Architecture (Phase 2.3 — Stage 1)

RecallBridge AI Phase 2.3 Stage 1 implements multi-person conversation support, multi-face visual tracking, post-session conversational speaker diarization, speaker-aware transcript generation, and manual speaker-to-person memory attribution.

---

## 1. Architectural Overview

```
                      +------------------------------------------+
                      |         Webcam Video Stream              |
                      +------------------------------------------+
                                           |
                                           v
                       Multi-Face Detection & Recognition
                       - faceapi.detectAllFaces() (TinyFaceDetector)
                       - 68-point landmarks + 128-d MobileNet descriptors
                       - Greedy 1-to-1 unique template matching (strictly avoids duplicates)
                       - IoU Multi-frame Face Tracker (track_id across frames)
                       - Real-time transparent canvas overlay with confidence pills
                                           |
                                           v
                      +------------------------------------------+
                      |       Microphone Audio Stream            |
                      +------------------------------------------+
                                           |
                                           v
                        Gemini 2.5 Live WebSocket Bridge
                        - PCM 16kHz audio streamed real-time
                        - Live caption display (real speech only)
                        - In-flight speech processing (never stored on disk)
                                           |
                                           v
                      +------------------------------------------+
                      |         Post-Session Finalization        |
                      +------------------------------------------+
                                           |
                                           v
                       Conversational Speaker Diarization
                       - Gemini Discourse Diarizer (temperature 0.1)
                       - Deterministic Turn Gap Fallback (pauses > 1500ms, turn markers)
                       - Output: ["Speaker 1", "Speaker 2", ...]
                                           |
                                           v
                       Manual Speaker-to-Person Review Screen
                       - Explicit mapping controls: Speaker 1 -> Person A, Speaker 2 -> Unidentified
                       - Dynamic re-attribution of candidate memories & transcript badges
                       - No automatic voice-to-face guessing without explicit confirmation
                                           |
                                           v
                       Speaker-Aware Memory Conflict Check & Storage
                       - Evidence quote verification & timestamp preservation
                       - Person-assigned memories run Phase 2.2.1 conflict detection
                       - Unmapped speakers produce unassigned candidate notes (person_id = None)
                       - Full transcript persistence strictly honors opt-in toggle
```

---

## 2. Technology Choice for Speaker Diarization

### Evaluated Options

1. **Third-Party Paid APIs (e.g. Deepgram Nova-2, AssemblyAI, pyannote API):**
   - *Pros:* High diarization accuracy.
   - *Cons:* Incurs ongoing per-minute costs ($0.004 - $0.015 / min), introduces third-party data processing contracts, violates strict offline/zero-cost constraints, and requires external API keys.
2. **Local Heavy Neural Models (e.g. PyTorch `pyannote.audio`):**
   - *Pros:* Fully local, audio-based speaker embeddings.
   - *Cons:* Adds 3.5GB+ of PyTorch dependencies and Hugging Face gated weights; requires CUDA GPU for reasonable latency; causes severe memory overhead on standard user laptops.
3. **Selected Solution: Post-Session Conversational Discourse Diarization via Gemini + Deterministic Turn-Gap Fallback:**
   - *Rationale:* RecallBridge AI already utilizes the Gemini API for live transcription and session summarization. Running conversational diarization on the transcript text during finalization adds **$0 in additional service costs** and **0MB in new dependencies**.
   - *Privacy & Consent:* No raw audio recordings are persisted or sent to third-party diarization vendors. Transcripts are analyzed in-flight.
   - *Offline/Quota Resiliency:* When Gemini is rate-limited (HTTP 429) or offline, the backend seamlessly switches to `fallback_turn_diarizer()`, which leverages temporal utterance gaps (>1500ms) and conversational discourse markers (e.g., question-response turn shifts).

### Cost Analysis
- **Incremental Cost:** **$0.00**.
- **Latency:** Diarization is performed concurrently with session finalization, adding under 1.2s to total post-session processing time.

---

## 3. Manual Speaker-to-Person Mapping Workflow

Strictly complying with privacy requirements, RecallBridge AI **never assumes a speaker's identity** based on camera presence or voice characteristics alone.

### Review Workflow
1. **Session Completion:** The user ends the live session and clicks **Summarize & extract memories**.
2. **Speaker Identification Card:**
   - Detected conversational voices (`Speaker 1`, `Speaker 2`) are presented in the review interface.
   - Initial state defaults to `Leave Unidentified / Personal Note`.
   - The dropdown presents:
     - **Recognised in conversation:** Enrolled individuals detected by the camera during that specific session.
     - **All Enrolled People:** All workspace profiles.
     - **Leave Unidentified:** Retains memory as unassigned.
3. **Dynamic Re-Attribution (`PATCH /api/sessions/{session_id}/speaker-mappings`):**
   - Changing a speaker mapping updates all candidate facts associated with that speaker.
   - Transcript segment badges (`Speaker 1` vs `Rahul`) update in real-time.
   - If a mapped person already has approved facts, Phase 2.2.1 conflict detection runs automatically to flag contradictions or superseding claims.
   - Removing a mapping reverts the candidate facts to `person_id = None`.

---

## 4. Multi-Face Tracking & Visual Bounding Boxes

Located in [`apps/web/src/lib/faceRecognition.ts`](file:///d:/RecallBridge%20AI/apps/web/src/lib/faceRecognition.ts) and [`apps/web/src/app/assistant/page.tsx`](file:///d:/RecallBridge%20AI/apps/web/src/app/assistant/page.tsx):
- **Simultaneous Multi-Face Detection:** Calls `detectAllFaces().withFaceLandmarks().withFaceDescriptors()`.
- **Greedy 1-to-1 Match Matching:** Sorts detected faces by Euclidean distance to enrolled templates. Each enrolled person is assigned to at most one face track per frame, preventing one identity from occupying multiple tracks simultaneously.
- **Track Smoothing:** IoU (Intersection-over-Union) bounding box tracking assigns stable `track_id` values across webcam frames.
- **Visual Feedback:** A transparent `<canvas>` renders green bounding boxes for verified enrolled identities, amber for ambiguous matches, and gray for unknown faces.
- **Context Switching:** Active participants in view are listed in the assistant sidebar, allowing the user to click between visible participants to inspect their respective verified memories.

---

## 5. Automated Tests

Added comprehensive test suite in [`apps/api/tests/test_multi_person_and_diarization.py`](file:///d:/RecallBridge%20AI/apps/api/tests/test_multi_person_and_diarization.py):
1. `test_01_fallback_turn_diarizer_separates_speakers_on_time_gaps`: Verifies turn alternation on gaps > 1500ms.
2. `test_02_fallback_turn_diarizer_handles_single_and_turn_markers`: Verifies conversational discourse markers and single-speaker cases.
3. `test_03_diarize_transcript_service_integration`: Verifies end-to-end diarization service contract.
4. `test_04_finalize_with_speaker_mapping_attributes_memories`: Confirms candidate memories and transcript segments adopt mapped identities.
5. `test_05_updating_speaker_mappings_reattributes_memories_and_labels`: Verifies dynamic re-attribution via PATCH endpoint.
6. `test_06_unmapped_speaker_produces_unassigned_candidate`: Enforces `person_id = None` for unassigned speakers.
7. `test_07_speaker_mapping_triggers_memory_conflict_check`: Confirms conflict detection triggers when assigning a voice to an enrolled person with existing memories.
8. `test_08_transcript_persistence_opt_in_respected_with_speakers`: Confirms speaker-diarized segments are discarded from disk when persistence is toggled OFF.

**Verification Status:**
- All 8 multi-person tests passed (`Ran 8 tests ... OK`).
- Full test suite passed without regression (`Ran 49 tests in 10.118s ... OK`).
- TypeScript check (`tsc --noEmit`) and Next.js production build (`next build`) compiled with 0 errors.

---

## 6. Known Limitations of Stage 1 & Recommendations for Stage 2

### Stage 1 Limitations
1. **Post-Session Only:** Speaker diarization runs at session finalization. During the active live conversation, captions stream without real-time speaker tags.
2. **Audio-Only / Text-Only Discourse Turn Analysis:** The diarizer relies on turn markers, pause gaps, and conversational context rather than physical acoustic voice embeddings.
3. **Manual Mapping Requirement:** The user must explicitly assign `Speaker 1` and `Speaker 2` to enrolled participants in the post-session interface.

### Recommendations for Stage 2
1. **Active Speaker Lip-Sync / Visual Voice Activity Detection (V-VAD):**
   - Track facial landmarks around mouth movement (`faceapi.landmarks.getMouth()`) synchronized with audio amplitude to suggest likely speakers (as suggestions, requiring confirmation).
2. **Client-Side Voice Enrollment:**
   - Collect 3-5s voice sample during person enrollment and generate lightweight voice embeddings (using WebAssembly or Web Audio API) to suggest matches without sending raw audio to third parties.
3. **Streaming Diarization:**
   - Migrate to WebRTC / chunked acoustic diarization if Gemini Live introduces native multi-speaker labeling in upcoming API revisions.
