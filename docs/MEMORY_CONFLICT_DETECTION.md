# Intelligent Memory Contradiction & Supersession Detection (Phase 2.2.1)

## 1. Overview & Core Philosophy

As RecallBridge AI assists users over days, weeks, and years, information naturally changes. A person moves to a new city, changes employers, adopts new dietary habits, or takes temporary trips. Without intelligent conflict management, memory stores accumulate contradictory, outdated, or confusing facts.

### The Immutable Ground Rule
> **RecallBridge AI NEVER automatically overwrites, deletes, or silently modifies an existing approved memory.**
> Every conflict resolution is an explicit user choice. When an existing fact is superseded, it is **never deleted**; it is marked as superseded and retained in historical provenance.

---

## 2. The 5 Relationship Classifications

When a newly proposed candidate memory is analyzed against existing approved memories for the same person, the system distinguishes between five distinct relationships:

| Classification | Meaning | Action Taken |
| :--- | :--- | :--- |
| **`contradiction`** | The two statements directly conflict or cannot both be true simultaneously (e.g., *"Lives in Delhi"* vs *"Lives in Mumbai"*). | Flagged as `potential` conflict. User chooses resolution. |
| **`supersedes`** | The new statement represents an update, relocation, or change of status over time (e.g., *"Lives in Delhi"* vs *"Moved to Mumbai last week"*). | Flagged as `potential` conflict. Recommends replacement with confirmation. |
| **`temporary_event`** | The new statement describes a transient trip, short-term visit, or temporary state that does **not** contradict permanent facts (e.g., *"Lives in Delhi"* vs *"Visiting Mumbai this weekend"*). | Coexists happily without false positive warnings. |
| **`complementary`** | The statements provide compatible, additive details (e.g., *"Works at TCS"* vs *"Works as a software engineer"*). | Coexists happily without conflict. |
| **`uncertain`** | Ambiguous relationship or insufficient context to determine relationship conclusively. | Flagged for explicit user clarification. |

---

## 3. Data Model Extensions

The `memories` document schema in RecallBridge AI was extended with the following non-breaking provenance attributes:

```typescript
export type Memory = {
  id: string;
  claim: string;
  person_id: string | null;
  category: string;
  evidence_quote: string | null;
  source_type: string;
  status: 'proposed' | 'approved' | 'rejected';
  
  // Phase 2.2.1 Conflict & Supersession Attributes
  conflict_status?: 'none' | 'potential' | 'confirmed' | 'resolved';
  conflict_type?: 'contradiction' | 'supersedes' | 'temporary_event' | 'complementary' | 'uncertain' | null;
  conflicting_memory_ids?: string[];
  supersedes_memory_id?: string | null;      // ID of older memory replaced by this memory
  superseded_by_memory_id?: string | null;   // ID of newer memory that replaced this memory
  
  created_at: string;
  updated_at: string;
  reviewed_at?: string | null;
};
```

---

## 4. API Endpoints

### 4.1 Check Conflict: `POST /api/memories/check-conflict`
Analyzes whether a proposed memory conflicts with any active approved memories for a person.

- **Request Body:**
  ```json
  {
    "proposed_memory_id": "optional-uuid",
    "claim": "optional-text",
    "category": "optional-category",
    "person_id": "person-uuid"
  }
  ```
- **Response:**
  ```json
  {
    "has_conflicts": true,
    "conflict_type": "supersedes",
    "conflicts": [
      {
        "existing_memory_id": "mem-123",
        "existing_claim": "Lives in Delhi",
        "existing_category": "location",
        "existing_date": "2026-01-15T10:00:00Z",
        "relationship": "supersedes",
        "confidence": 0.85,
        "explanation": "Statement indicates relocation over time."
      }
    ]
  }
  ```

### 4.2 Resolve Conflict: `POST /api/memories/{id}/resolve-conflict`
Enables user-driven conflict resolution without silent side-effects.

- **Actions:**
  1. **`replace_existing`**:
     - Requires `existing_memory_id`.
     - Marks proposed memory: `status="approved"`, `supersedes_memory_id=existing_id`, `conflict_status="resolved"`.
     - Marks existing memory: `superseded_by_memory_id=proposed_id`. (Preserved for history; never deleted!)
     - Logs audit action: `conflict_resolved_replace`.
  2. **`keep_both`**:
     - Marks proposed memory: `status="approved"`, `conflict_status="resolved"`.
     - Existing memory unchanged.
     - Logs audit action: `conflict_resolved_keep_both`.
  3. **`reject_new`**:
     - Marks proposed memory: `status="rejected"`, `conflict_status="resolved"`.
     - Existing memory unchanged.
     - Logs audit action: `conflict_resolved_reject`.
  4. **`defer_review`**:
     - Marks proposed memory: `conflict_status="potential"`.
     - Leaves memory in review queue.
     - Logs audit action: `conflict_review_deferred`.

### 4.3 Context Retrieval Filtering: `GET /api/people/{id}/context`
- Active `facts` list **strictly excludes** superseded memories (`not superseded_by_memory_id`). Live face recognition only receives current, non-outdated information.
- A new `superseded_facts` list returns historical memories for provenance and inspection.

### 4.4 Search Filtering: `POST /api/memories/search`
- By default, searches active memories (`include_superseded: false`).
- Passing `include_superseded: true` allows users and auditors to search across historical superseded facts.

---

## 5. User Interface (UI) Workflows

1. **Needs Review Tab (`/memories`)**:
   - Selecting an enrolled person from the **Assign to** dropdown automatically triggers conflict analysis.
   - If a conflict or supersession is detected, a prominent warning card appears with color-coded relationship badges:
     - ⚠️ `Contradiction` (Red badge)
     - 🔄 `Supersedes` (Blue badge)
     - ❓ `Uncertain` (Amber badge)
   - Provides side-by-side comparison of the existing fact vs newly proposed candidate with Gemini explanation.
   - Provides 4 direct action buttons:
     - **Replace Older Fact**: Prompts with confirmation modal before updating.
     - **Keep Both Facts**: Retains both as approved facts.
     - **Reject New Candidate**: Archives new fact.
     - **Defer Review**: Retains in queue for later inspection.
2. **Approved Facts & History (`/memories`)**:
   - Toggle between **Active Verified Facts** and **Superseded Facts & History**.
   - Superseded facts display a distinct `SUPERSEDED` badge.
   - Replacement facts display an `UPDATED FACT` badge.
3. **Person Detail View (`/people/[id]`)**:
   - Lists active verified memories in the main section.
   - Includes an expandable **📜 Memory History & Superseded Facts** accordion preserving the exact timestamp and claims of replaced knowledge.

---

## 6. Test Suite & Verification Scenarios

The test suite in `apps/api/tests/test_memory_conflict.py` verifies all 20 specified scenarios:

| # | Test Scenario | Status |
| :--- | :--- | :--- |
| 1 | Contradiction detection (`"Lives in Mumbai"` vs `"Lives in Delhi"`) | Passed |
| 2 | Supersedes detection (`"Moved to Mumbai last week"` vs `"Lives in Delhi"`) | Passed |
| 3 | Temporary event detection (`"Visiting Mumbai this weekend"`) | Passed |
| 4 | Complementary information coexistence | Passed |
| 5 | Uncertain relationship fallback handling | Passed |
| 6 | Cross-person isolation (Person A's fact never conflicts with Person B) | Passed |
| 7 | Unassigned memory handling (`person_id=None` does not trigger false conflicts) | Passed |
| 8 | Empty person memory history handling | Passed |
| 9 | `replace_existing` resolution logic and supersession linking | Passed |
| 10 | `keep_both` resolution logic | Passed |
| 11 | `reject_new` resolution logic | Passed |
| 12 | `defer_review` resolution logic | Passed |
| 13 | Rejection of invalid resolution action with 422 | Passed |
| 14 | Rejection of `replace_existing` with missing target ID (422) | Passed |
| 15 | Rejection of `replace_existing` with nonexistent target ID (404) | Passed |
| 16 | Rejection of nonexistent proposed memory check (404) | Passed |
| 17 | `GET /api/people/{id}/context` excludes superseded facts from active list | Passed |
| 18 | `POST /api/memories/search` excludes superseded facts by default | Passed |
| 19 | Graceful fallback on LLM provider failure or missing key | Passed |
| 20 | Audit event persistence for all conflict resolution choices | Passed |

---

## 7. Privacy & Safety Commitments

1. **Evidence Verification:** Every proposed memory retains its exact verified source transcript evidence quote.
2. **Zero Auto-Attribution:** As established in Phase 2.1, newly proposed memories are unassigned until user selection.
3. **Zero Leaked Logs:** Server logs contain sanitized metadata only. Raw conversation quotes, transcripts, and personal claims are never written to disk logs.
