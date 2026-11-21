# RecallBridge AI — Phase 2 Implementation Plan

This implementation plan addresses the critical gaps, privacy violations, and reliability weaknesses identified in `docs/RELIABILITY_PRIVACY_AUDIT.md`.

---

## 1. Plan Overview & Architectural Principles

1. **Privacy-by-Default:** Transcript text must never be persisted without explicit user opt-in during session finalization or via workspace settings.
2. **Honest Attribution:** No automatic fallback to the visible face. If Gemini does not explicitly mention the speaker or participant name, facts must default to unassigned (`person_id = None`) requiring explicit user assignment during review.
3. **Zero Log Leaks:** Never log transcript fragments, quotes, or personal identifiers to console or telemetry.
4. **Preserve Working Workflows:** Maintain all existing UI and API contracts without breaking the current Next.js or FastAPI implementations.

---

## 2. Prioritized Task Breakdown

### Phase 2.1: Critical Privacy & Attribution Fixes (P0 - Immediate)

#### Task 2.1.1: Fix Transcript Persistence Opt-In (SEC-01)
- **Problem:** `POST /api/sessions/{session_id}/finalize` currently inserts all transcript segments into `transcript_segments` collection and marks `session["transcript_saved"] = True` unconditionally.
- **Solution:**
  - Update `FinalizeInput` schema in `apps/api/app/main.py` to add an optional `save_transcript: bool | None = None`.
  - In `sessions_finalize`, determine whether to persist segments by checking:
    `should_save = body.save_transcript if body.save_transcript is not None else ws_settings.get("save_full_transcript_by_default", False)`.
  - Only write to `transcript_segments` if `should_save` is `True`.
  - Set `session["transcript_saved"] = should_save`.
  - Update the Live Assistant post-session review modal (`apps/web/src/app/assistant/page.tsx`) to present a clear checkbox: *"Save full spoken transcript for this session (Optional)"*, defaulting to the workspace setting.
- **Affected Files:**
  - `apps/api/app/main.py`
  - `apps/web/src/lib/api.ts`
  - `apps/web/src/app/assistant/page.tsx`
  - `apps/web/src/app/sessions/[id]/page.tsx`
- **Acceptance Criteria:**
  - When finalized with `save_transcript: false`, `transcript_segments` count for the session is 0, and `session.transcript_saved` is `False`.
  - When finalized with `save_transcript: true`, segments are persisted and viewable in session details.
  - Existing automated tests pass and new test covers both boolean branches.

#### Task 2.1.2: Eliminate Automatic Attribution to Visible Face (SEC-02)
- **Problem:** `default_person_id = body.participant_person_ids[0] if len(body.participant_person_ids) == 1 else None` assigns claims to the enrolled person even when the speaker was talking about themselves or another party.
- **Solution:**
  - Remove `default_person_id` fallback in `apps/api/app/main.py`.
  - Only assign `person_id` if `candidate.person_name_mentioned` matches an enrolled participant's name (case-insensitive).
  - If no match is found, assign `person_id = None`. The fact will be marked `source_type = "transcript"` and `status = "proposed"`, with `person_name_mentioned = None`.
  - In `apps/web/src/app/memories/page.tsx` and the assistant review drawer, provide an inline dropdown to allow the user to manually assign the fact to any enrolled person or keep it as a personal note before approving.
- **Affected Files:**
  - `apps/api/app/main.py`
  - `apps/web/src/app/assistant/page.tsx`
  - `apps/web/src/app/memories/page.tsx`
- **Acceptance Criteria:**
  - Extracted facts without an explicit name match have `person_id = None`.
  - User can select a person from a dropdown when approving.

#### Task 2.1.3: Sanitize Operational Logs (SEC-03)
- **Problem:** `logger.warning("Skipping candidate with unverifiable evidence quote: %s", evidence_quote)` prints raw speech fragments to server logs.
- **Solution:**
  - Replace with: `logger.warning("Skipping candidate memory due to unverifiable evidence quote match (candidate index %s)", idx)`.
  - Audit all other logger statements in `apps/api/app/` to ensure zero transcript or biometric descriptor logging.
- **Affected Files:**
  - `apps/api/app/main.py`
  - `apps/api/app/services/gemini_service.py`
- **Acceptance Criteria:**
  - Search of codebase for `logger.*` shows no format strings interpolating `transcript_text`, `evidence_quote`, `claim`, or descriptors.

---

### Phase 2.2: Memory Reliability & Contradiction Flagging (P1 - High)

#### Task 2.2.1: Contradiction & Superseded Fact Detection (SEC-05) — [COMPLETED]
- **Implemented:** Full intelligent contradiction, supersession, temporary event, complementary, and uncertain classification system (`docs/MEMORY_CONFLICT_DETECTION.md`).
- **Features:**
  - `apps/api/app/services/conflict_prompts.py` and `memory_conflict_service.py` with Gemini classification and deterministic heuristic fallback.
  - Endpoints: `POST /api/memories/check-conflict` and `POST /api/memories/{id}/resolve-conflict`.
  - 4 explicit user resolution actions: `replace_existing`, `keep_both`, `reject_new`, and `defer_review`.
  - Zero silent modification / overwrite: superseded memories are preserved for history and never deleted.
  - `GET /api/people/{id}/context` filters out superseded facts from active reminders; returns `superseded_facts` for provenance.
  - `POST /api/memories/search` excludes superseded facts by default (`include_superseded: false`).
  - Frontend UI in `apps/web/src/app/memories/page.tsx` and `people/[id]/page.tsx` with Conflict Alert cards, side-by-side comparison, confirmation modals, and history views.
  - 20/20 automated test scenarios passing in `apps/api/tests/test_memory_conflict.py`. Full test suite: 35/35 passing.

#### Task 2.2.2: Face Enrollment Quality Assurance (SEC-04)
- **Problem:** Face enrollment allows captures with faces too small or extreme head angles.
- **Solution:**
  - In `apps/web/src/lib/faceRecognition.ts`, inspect `detection.box`:
    - Require `detection.box.width >= 100 && detection.box.height >= 100`.
    - Inspect landmark points to ensure basic frontal pose (nose tip between eye corners).
    - Return a clear instructional error: *"Please move closer to the camera"* or *"Please face the camera directly"*.
- **Affected Files:**
  - `apps/web/src/lib/faceRecognition.ts`
  - `apps/web/src/app/people/[id]/page.tsx`
- **Acceptance Criteria:**
  - Frame capture rejects distant or turned faces with friendly guidance.

---

### Phase 2.3: Security, Search & Cleanup (P2 - Medium)

#### Task 2.3.1: Typed Search Payload Validation (SEC-06)
- **Problem:** `POST /api/memories/search` takes `body: dict`.
- **Solution:**
  - Define `MemorySearchInput(BaseModel)` with `query: str = Field(min_length=1, max_length=200)`, optional `person_id`, `category`.
- **Affected Files:**
  - `apps/api/app/main.py`
- **Acceptance Criteria:**
  - Empty or oversized query strings return HTTP 422 standard validation errors.

#### Task 2.3.2: Orphan Participant Cleanup on Person Deletion (SEC-07)
- **Problem:** Deleting a person does not update `session.participant_person_ids`.
- **Solution:**
  - In `DELETE /api/people/{person_id}`, update all sessions containing `person_id` in `participant_person_ids` by removing that ID or replacing with an anonymized label.
- **Affected Files:**
  - `apps/api/app/main.py`
- **Acceptance Criteria:**
  - Post-deletion, no session lists the deleted person's ID.

---

## 3. Dependency Graph

```
[2.1.1 Fix Transcript Persistence]  --> [Verify Session Detail & Settings UI]
[2.1.2 Eliminate Auto-Attribution] --> [Update Review Drawer & Approval Flow]
[2.1.3 Sanitize Operational Logs]   --> [Log Audit Verification]
             |
             v
[2.2.1 Contradiction Detection]     --> [Memories Review Tab Enhancement]
[2.2.2 Face Enrollment QA]          --> [Person Enrollment Camera UI]
             |
             v
[2.3.1 Typed Search Payload]        --> [Search Integration Tests]
[2.3.2 Orphan Participant Cleanup]  --> [Person Deletion Tests]
```

---

## 4. Testing Requirements & Verification Matrix

| Task | Automated Test to Add | Manual Verification Step |
| :--- | :--- | :--- |
| **2.1.1** | `test_finalize_respects_transcript_opt_in_false` and `_true` in `test_api_endpoints.py` | Finalize a live session with toggle unchecked; verify `/sessions/[id]` shows "Transcript: Discarded" and 0 segments. |
| **2.1.2** | `test_finalize_no_auto_attribution_when_name_absent` | Finalize session with 1 participant where quote is generic; verify `person_id` is None. |
| **2.1.3** | Code scan unit test checking logger format strings in `test_basic.py` | Inspect console output during test run; ensure 0 raw quote strings logged. |
| **2.2.1** | `test_conflict_check_endpoint` | Propose conflicting fact; verify warning badge appears in `/memories` Needs Review tab. |
| **2.2.2** | Unit test verifying quality check rejection for bounding box < 100px | Attempt enrollment with camera far away; verify UI shows "Please move closer". |
| **2.3.1** | `test_search_input_validation` (empty string, excess chars) | Test via API test client for 422 response. |
| **2.3.2** | `test_person_delete_cleans_session_participants` | Create session with person, delete person, check session participants list. |
