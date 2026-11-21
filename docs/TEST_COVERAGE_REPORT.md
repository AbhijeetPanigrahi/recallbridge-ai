# RecallBridge AI — Test Coverage Report

**Date:** October 30, 2026  
**Audited Components:** Backend (`apps/api`), Frontend (`apps/web`)  
**Test Frameworks:** Python `unittest` + `fastapi.testclient` (Backend); TypeScript strict compiler `tsc` (Frontend)

---

## 1. Executive Summary

| Test Suite | Total Tests | Passing | Failing | Execution Time | Coverage Scope |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Backend Unit & Config** (`test_basic.py`) | 3 | 3 | 0 | ~0.005s | Settings loading, blank DB schema, evidence string verification |
| **Backend Endpoints & API** (`test_api_endpoints.py`) | 5 | 5 | 0 | ~0.385s | Health check, settings PATCH, memory CRUD + search, export, audit log |
| **Frontend Static Typing** (`tsc --noEmit`) | Full app | 100% | 0 | ~6.5s | Strict TypeScript validation of App Router pages, components, and types |
| **Frontend Automated Unit/Component Tests** | **0** | **0** | **0** | N/A | **Critical Gap:** No Vitest/Jest/React Testing Library setup in `apps/web` |
| **End-to-End (E2E) Browser Tests** | **0** | **0** | **0** | N/A | **Critical Gap:** No Playwright/Cypress automated camera/mic flow tests |

---

## 2. Actual Test Execution Results

### 2.1 Backend Automated Test Suite Execution
```text
Command: cd "D:\RecallBridge AI\apps\api"; .\.venv\Scripts\python.exe -m unittest discover -s "tests" -p "test_*.py" -v

test_audit_events (test_api_endpoints.ApiEndpointTests.test_audit_events) ... ok
test_health (test_api_endpoints.ApiEndpointTests.test_health) ... ok
test_memories_crud_and_search (test_api_endpoints.ApiEndpointTests.test_memories_crud_and_search) ... ok
test_privacy_export (test_api_endpoints.ApiEndpointTests.test_privacy_export) ... ok
test_settings_flow (test_api_endpoints.ApiEndpointTests.test_settings_flow) ... ok
test_gemini_evidence_verification (test_basic.BackendApiTests.test_gemini_evidence_verification)
Simulate how summarize_session evidence quotes are checked against transcripts. ... ok
test_settings_load (test_basic.BackendApiTests.test_settings_load) ... ok
test_store_memory_blank (test_basic.BackendApiTests.test_store_memory_blank) ... ok

----------------------------------------------------------------------
Ran 8 tests in 0.390s

OK
```

### 2.2 Frontend Type Checking
```text
Command: npm --workspace apps/web exec tsc -- --noEmit
Result: Exited with code 0. (0 type errors across all 11 routes and 14 components)
```

### 2.3 Next.js Production Build
```text
Command: cd "d:\RecallBridge AI\apps\web"; npx next build --webpack
Result: Exited with code 0.
Prerendered routes:
┌ ○ /
├ ○ /_not-found
├ ○ /assistant
├ ○ /memories
├ ○ /people
├   /people/[id]
├ ○ /sessions
├   /sessions/[id]
└ ○ /settings
```

---

## 3. Inventory of Existing Tests

### 3.1 `apps/api/tests/test_basic.py`
1. `test_settings_load`: Asserts environment config defaults (`api_port == 8000`, `embedding_dimensions == 768`).
2. `test_store_memory_blank`: Asserts that `_blank()` initializes all 6 collections (`people`, `memories`, `sessions`, `transcript_segments`, `workspace_settings`, `audit_events`).
3. `test_gemini_evidence_verification`: Unit test simulating substring evidence quote matching and asserting that fabricated candidate quotes are rejected.

### 3.2 `apps/api/tests/test_api_endpoints.py`
1. `test_health`: Verifies `GET /api/health` returns HTTP 200 with `status: "ok"`.
2. `test_settings_flow`: Verifies `GET /api/settings` and `PATCH /api/settings` correctly persist updated values like `face_match_threshold`.
3. `test_memories_crud_and_search`: Tests end-to-end memory lifecycle: `POST /api/memories` -> `GET /api/memories/{id}` -> `PATCH /api/memories/{id}` -> `POST /api/memories/search` -> `DELETE /api/memories/{id}`.
4. `test_privacy_export`: Verifies `GET /api/privacy/export` dumps non-biometric records and metadata counts.
5. `test_audit_events`: Verifies `GET /api/audit-events` returns chronological list of state change logs.

---

## 4. Missing Test Cases & Coverage Gaps

### 4.1 Missing Privacy & Consent Tests (High Priority)
- [ ] **Transcript Persistence Opt-in Branches:** No test verifies that finalizing a session with `save_transcript=False` leaves `transcript_segments` empty.
- [ ] **Biometric Consent Enforcement:** No test checks that `POST /api/people/{id}/face-templates` rejects requests if `consent.status != "granted"`.
- [ ] **Profile Creation Consent Enforcement:** No test checks that `POST /api/people` rejects creation when `consent_granted=False`.
- [ ] **Biometric Cascade Revocation:** No test checks that `POST /api/people/{id}/revoke-consent` purges `face_templates`.

### 4.2 Missing Attribution & Reliability Tests (High Priority)
- [ ] **Speaker Attribution Integrity:** No test verifies that unassigned quotes are NOT attributed to visible faces when multiple people or unmentioned speakers are present.
- [ ] **Duplicate Finalization Conflict:** No test checks that calling `/finalize` on an already completed session returns HTTP 409.
- [ ] **Empty Transcript Finalization:** No test verifies that `/finalize` rejects empty transcripts with HTTP 422.
- [ ] **Sensitive Memory Flagging:** No test checks that health/financial claims receive `sensitivity: "sensitive"`.

### 4.3 Missing Security & WebSocket Tests (Medium Priority)
- [ ] **Origin Verification on WebSocket:** No test verifies `/ws/transcription` rejects requests with untrusted or missing `Origin` headers (HTTP 1008).
- [ ] **Missing API Key Guardrail:** No test verifies that `/ws/transcription` closes with code 1013 when `GEMINI_API_KEY` is empty.
- [ ] **Chunk Size & Sequence Limits:** No test checks that audio chunks > 64KB or non-consecutive sequences terminate the socket.
- [ ] **Search Input Validation:** No test checks that `/api/memories/search` rejects non-string queries or queries exceeding 500 characters.

### 4.4 Missing Frontend Automated Tests (High Priority)
- [ ] **Face Matching Algorithm Unit Tests:** No automated tests for `matchDescriptor` evaluating:
  - Unknown descriptor > 0.55 distance.
  - Ambiguous descriptor (two matches within 0.05).
  - High vs. medium vs. low confidence grading.
- [ ] **Component Unit Tests:**
  - `MemoryCard` edit/delete trigger and status styling.
  - `PersonModal` validation and consent checkbox toggle.
  - Post-session review drawer rendering.

---

## 5. Recommended Test Implementation Plan

```mermaid
flowchart TD
  subgraph Unit & Endpoint Tests [Backend Automated Test Additions]
    T1[test_transcript_persistence_opt_in] --> T2[test_consent_enforcement_and_revocation]
    T2 --> T3[test_attribution_no_auto_assignment]
    T3 --> T4[test_websocket_origin_and_guardrails]
  end

  subgraph Frontend Unit Tests [Client-Side Unit Additions]
    F1[Setup Vitest in apps/web] --> F2[test_matchDescriptor_ambiguity_and_thresholds]
    F2 --> F3[test_pcm16_downsampling_and_encoding]
  end
```

### Priority Order for Test Additions
1. **Week 1:** Add 6 backend test cases in `apps/api/tests/test_privacy_and_attribution.py` covering transcript persistence opt-in, consent revocation, and attribution boundaries.
2. **Week 1:** Add WebSocket integration tests using FastAPI's `TestClient.websocket_connect`.
3. **Week 2:** Initialize Vitest in `apps/web` with unit tests for `matchDescriptor` and audio PCM conversion.
