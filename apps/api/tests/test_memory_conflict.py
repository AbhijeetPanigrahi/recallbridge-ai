"""
Tests for Phase 2.2.1: Intelligent Memory Contradiction & Supersession Detection.

Covers all 20 specified verification scenarios:
1. Contradiction detection
2. Supersedes detection
3. Temporary event detection
4. Complementary information coexistence
5. Uncertain relationship handling
6. Cross-person isolation (no cross-person leakage)
7. Unassigned memory handling (person_id=None)
8. No existing memories for person handling
9. replace_existing resolution
10. keep_both resolution
11. reject_new resolution
12. defer_review resolution
13. Invalid resolution action (422)
14. Missing existing_memory_id for replace_existing (422)
15. Nonexistent existing_memory_id for replace_existing (404)
16. Nonexistent proposed memory in check-conflict (404)
17. Context endpoint filters superseded memories from active facts
18. Search endpoint filters superseded memories by default
19. Graceful fallback on LLM provider failure
20. Audit event logging for all conflict resolution actions
"""

import json
from pathlib import Path
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app
from app.auth import create_access_token
from app import store
from app.services.memory_conflict_service import (
    classify_memory_pair,
    fallback_heuristic_classifier,
    check_memory_conflicts,
)


class MemoryConflictTests(IsolatedAsyncioTestCase):
    def setUp(self):
        self.data_dir = Path(__file__).resolve().parents[1] / "data"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.orig_data_file = store.DATA_FILE
        self.test_data_file = self.data_dir / "test-conflict-workspace.json"
        store.DATA_FILE = self.test_data_file

        # Fresh isolated test workspace state
        blank = {
            "people": [],
            "memories": [],
            "sessions": [],
            "audit_events": [],
            "transcript_segments": [],
            "workspace_settings": [],
        }
        self.test_data_file.write_text(json.dumps(blank, indent=2), encoding="utf-8")
        token = create_access_token({"sub": "dev_user", "email": "demo@example.com", "workspace_id": "local-dev"})
        self.client = TestClient(app, headers={"Authorization": f"Bearer {token}"})

    def tearDown(self):
        store.DATA_FILE = self.orig_data_file
        if self.test_data_file.exists():
            try:
                self.test_data_file.unlink()
            except OSError:
                pass

    # 1. Contradiction detection
    def test_01_contradiction_detection(self):
        res = fallback_heuristic_classifier(
            proposed_claim="Lives in Mumbai",
            existing_claim="Lives in Delhi"
        )
        self.assertEqual(res["relationship"], "contradiction")

    # 2. Supersedes detection
    def test_02_supersedes_detection(self):
        res = fallback_heuristic_classifier(
            proposed_claim="Moved to Mumbai last week",
            existing_claim="Lives in Delhi"
        )
        self.assertEqual(res["relationship"], "supersedes")

    # 3. Temporary event detection
    def test_03_temporary_event_detection(self):
        res = fallback_heuristic_classifier(
            proposed_claim="Visiting Mumbai this weekend",
            existing_claim="Lives in Delhi"
        )
        self.assertEqual(res["relationship"], "temporary_event")

    # 4. Complementary information
    def test_04_complementary_information(self):
        res = fallback_heuristic_classifier(
            proposed_claim="Works at TCS",
            existing_claim="Works at TCS"
        )
        self.assertEqual(res["relationship"], "complementary")

    # 5. Uncertain relationship
    def test_05_uncertain_relationship(self):
        res = fallback_heuristic_classifier(
            proposed_claim="Has two siblings",
            existing_claim="Likes cycling in the park"
        )
        self.assertEqual(res["relationship"], "uncertain")

    # 6. Cross-person isolation: proposed memory for Person A does not conflict with Person B
    async def test_06_cross_person_isolation(self):
        person_a_id = str(uuid4())
        person_b_id = str(uuid4())

        existing_b = {
            "id": "mem-b1",
            "person_id": person_b_id,
            "claim": "Lives in Delhi",
            "category": "location",
            "status": "approved",
            "deleted_at": None,
        }

        proposed_a = {
            "id": "mem-a1",
            "person_id": person_a_id,
            "claim": "Lives in Mumbai",
            "category": "location",
            "status": "proposed",
        }

        result = await check_memory_conflicts(
            proposed_memory=proposed_a,
            person_id=person_a_id,
            existing_memories=[existing_b],
        )
        self.assertFalse(result["has_conflicts"])
        self.assertEqual(len(result["conflicts"]), 0)

    # 7. Unassigned memory handling (person_id=None)
    async def test_07_unassigned_memory_handling(self):
        existing = {
            "id": "mem-1",
            "person_id": "person-1",
            "claim": "Lives in Delhi",
            "status": "approved",
        }
        proposed = {
            "id": "mem-prop",
            "person_id": None,
            "claim": "Lives in Mumbai",
            "status": "proposed",
        }
        result = await check_memory_conflicts(
            proposed_memory=proposed,
            person_id=None,
            existing_memories=[existing],
        )
        self.assertFalse(result["has_conflicts"])
        self.assertEqual(result["conflicts"], [])

    # 8. No existing approved memories for person
    async def test_08_no_existing_memories_for_person(self):
        proposed = {
            "id": "mem-prop",
            "person_id": "person-new",
            "claim": "Loves Earl Grey tea",
            "status": "proposed",
        }
        result = await check_memory_conflicts(
            proposed_memory=proposed,
            person_id="person-new",
            existing_memories=[],
        )
        self.assertFalse(result["has_conflicts"])
        self.assertEqual(result["conflicts"], [])

    # 9. Resolution: replace_existing
    async def test_09_replace_existing_resolution(self):
        person_id = str(uuid4())
        await store.save_doc("people", {
            "id": person_id,
            "display_name": "Aarav Sharma",
            "consent_granted": True,
        })
        existing = await store.save_doc("memories", {
            "id": "mem-exist-1",
            "person_id": person_id,
            "claim": "Lives in Delhi",
            "status": "approved",
            "source_type": "user_entered",
            "created_at": store.utc_now(),
        })
        proposed = await store.save_doc("memories", {
            "id": "mem-prop-1",
            "person_id": person_id,
            "claim": "Moved to Mumbai last week",
            "status": "proposed",
            "source_type": "transcript",
            "created_at": store.utc_now(),
        })

        resp = self.client.post(
            f"/api/memories/{proposed['id']}/resolve-conflict",
            json={"action": "replace_existing", "existing_memory_id": existing["id"]},
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data["resolved"])
        self.assertEqual(data["action"], "replace_existing")

        # Verify proposed memory is now approved and links to supersedes
        updated_proposed = await store.get_doc("memories", proposed["id"])
        self.assertEqual(updated_proposed["status"], "approved")
        self.assertEqual(updated_proposed["supersedes_memory_id"], existing["id"])
        self.assertEqual(updated_proposed["conflict_status"], "resolved")

        # Verify existing memory is NOT deleted, but marked superseded
        updated_existing = await store.get_doc("memories", existing["id"])
        self.assertEqual(updated_existing["status"], "approved")
        self.assertEqual(updated_existing["superseded_by_memory_id"], proposed["id"])

    # 10. Resolution: keep_both
    async def test_10_keep_both_resolution(self):
        person_id = str(uuid4())
        await store.save_doc("people", {
            "id": person_id,
            "display_name": "Priya Patel",
            "consent_granted": True,
        })
        existing = await store.save_doc("memories", {
            "id": "mem-exist-2",
            "person_id": person_id,
            "claim": "Works as a software engineer",
            "status": "approved",
            "created_at": store.utc_now(),
        })
        proposed = await store.save_doc("memories", {
            "id": "mem-prop-2",
            "person_id": person_id,
            "claim": "Specializes in distributed systems",
            "status": "proposed",
            "created_at": store.utc_now(),
        })

        resp = self.client.post(
            f"/api/memories/{proposed['id']}/resolve-conflict",
            json={"action": "keep_both"},
        )
        self.assertEqual(resp.status_code, 200)

        updated_proposed = await store.get_doc("memories", proposed["id"])
        self.assertEqual(updated_proposed["status"], "approved")
        self.assertEqual(updated_proposed["conflict_status"], "resolved")

        updated_existing = await store.get_doc("memories", existing["id"])
        self.assertIsNone(updated_existing.get("superseded_by_memory_id"))

    # 11. Resolution: reject_new
    async def test_11_reject_new_resolution(self):
        proposed = await store.save_doc("memories", {
            "id": "mem-prop-3",
            "person_id": "person-x",
            "claim": "Dislikes Indian food",
            "status": "proposed",
            "created_at": store.utc_now(),
        })

        resp = self.client.post(
            f"/api/memories/{proposed['id']}/resolve-conflict",
            json={"action": "reject_new"},
        )
        self.assertEqual(resp.status_code, 200)

        updated_proposed = await store.get_doc("memories", proposed["id"])
        self.assertEqual(updated_proposed["status"], "rejected")
        self.assertEqual(updated_proposed["conflict_status"], "resolved")

    # 12. Resolution: defer_review
    async def test_12_defer_review_resolution(self):
        proposed = await store.save_doc("memories", {
            "id": "mem-prop-4",
            "person_id": "person-x",
            "claim": "Uncertain statement",
            "status": "proposed",
            "created_at": store.utc_now(),
        })

        resp = self.client.post(
            f"/api/memories/{proposed['id']}/resolve-conflict",
            json={"action": "defer_review"},
        )
        self.assertEqual(resp.status_code, 200)

        updated_proposed = await store.get_doc("memories", proposed["id"])
        self.assertEqual(updated_proposed["status"], "proposed")
        self.assertEqual(updated_proposed["conflict_status"], "potential")

    # 13. Invalid resolution action (422)
    async def test_13_invalid_action(self):
        proposed = await store.save_doc("memories", {
            "id": "mem-prop-5",
            "claim": "Some claim",
            "status": "proposed",
        })
        resp = self.client.post(
            f"/api/memories/{proposed['id']}/resolve-conflict",
            json={"action": "invalid_action_name"},
        )
        self.assertEqual(resp.status_code, 422)

    # 14. Missing existing_memory_id for replace_existing (422)
    async def test_14_missing_target_for_replace(self):
        proposed = await store.save_doc("memories", {
            "id": "mem-prop-6",
            "claim": "Some claim",
            "status": "proposed",
        })
        resp = self.client.post(
            f"/api/memories/{proposed['id']}/resolve-conflict",
            json={"action": "replace_existing"},
        )
        self.assertEqual(resp.status_code, 422)

    # 15. Nonexistent existing_memory_id for replace_existing (404)
    async def test_15_nonexistent_target_for_replace(self):
        proposed = await store.save_doc("memories", {
            "id": "mem-prop-7",
            "claim": "Some claim",
            "status": "proposed",
        })
        resp = self.client.post(
            f"/api/memories/{proposed['id']}/resolve-conflict",
            json={"action": "replace_existing", "existing_memory_id": "does-not-exist"},
        )
        self.assertEqual(resp.status_code, 404)

    # 16. Nonexistent proposed memory in check-conflict (404)
    async def test_16_nonexistent_proposed_memory_check(self):
        resp = self.client.post(
            "/api/memories/check-conflict",
            json={"proposed_memory_id": "nonexistent-memory-id"},
        )
        self.assertEqual(resp.status_code, 404)

    # 17. Context endpoint filters superseded memories
    async def test_17_context_endpoint_superseded_filtering(self):
        person_id = str(uuid4())
        await store.save_doc("people", {
            "id": person_id,
            "display_name": "Kavita Rao",
            "consent_granted": True,
        })
        # Active memory
        await store.save_doc("memories", {
            "id": "mem-active",
            "person_id": person_id,
            "claim": "Lives in Bangalore",
            "status": "approved",
            "created_at": store.utc_now(),
        })
        # Superseded memory
        await store.save_doc("memories", {
            "id": "mem-superseded",
            "person_id": person_id,
            "claim": "Lives in Chennai",
            "status": "approved",
            "superseded_by_memory_id": "mem-active",
            "created_at": store.utc_now(),
        })

        resp = self.client.get(f"/api/people/{person_id}/context")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()

        active_claims = [f["claim"] for f in data["facts"]]
        self.assertIn("Lives in Bangalore", active_claims)
        self.assertNotIn("Lives in Chennai", active_claims)

        superseded_claims = [f["claim"] for f in data.get("superseded_facts", [])]
        self.assertIn("Lives in Chennai", superseded_claims)

    # 18. Search endpoint filters superseded memories by default
    async def test_18_search_endpoint_filters_superseded_by_default(self):
        person_id = str(uuid4())
        await store.save_doc("memories", {
            "id": "mem-search-active",
            "person_id": person_id,
            "claim": "Enjoys swimming in the morning",
            "status": "approved",
            "created_at": store.utc_now(),
        })
        await store.save_doc("memories", {
            "id": "mem-search-superseded",
            "person_id": person_id,
            "claim": "Enjoys swimming in the evening",
            "status": "approved",
            "superseded_by_memory_id": "mem-search-active",
            "created_at": store.utc_now(),
        })

        # Default search excludes superseded
        resp1 = self.client.post("/api/memories/search", json={"query": "swimming"})
        self.assertEqual(resp1.status_code, 200)
        results1 = [r["id"] for r in resp1.json()["results"]]
        self.assertIn("mem-search-active", results1)
        self.assertNotIn("mem-search-superseded", results1)

        # Explicit search includes superseded
        resp2 = self.client.post("/api/memories/search", json={"query": "swimming", "include_superseded": True})
        self.assertEqual(resp2.status_code, 200)
        results2 = [r["id"] for r in resp2.json()["results"]]
        self.assertIn("mem-search-active", results2)
        self.assertIn("mem-search-superseded", results2)

    # 19. Graceful fallback on provider failure / missing Gemini key
    async def test_19_provider_failure_graceful_fallback(self):
        class DummySettings:
            gemini_api_key = ""
            gemini_text_model = "gemini-3.5-flash"

        result = await classify_memory_pair(
            proposed_claim="Moved to Mumbai last week",
            proposed_category="location",
            existing_claim="Lives in Delhi",
            existing_category="location",
            existing_date="2026-01-01",
            person_name="Test Person",
            settings=DummySettings(),
        )
        self.assertIn(result["relationship"], {"contradiction", "supersedes", "temporary_event", "complementary", "uncertain"})
        self.assertGreaterEqual(result["confidence"], 0.0)

    # 20. Audit event logging for all conflict resolution actions
    async def test_20_audit_event_logging(self):
        person_id = str(uuid4())
        mem_id = str(uuid4())
        target_id = str(uuid4())

        await store.save_doc("memories", {
            "id": target_id,
            "person_id": person_id,
            "claim": "Target claim",
            "status": "approved",
        })
        await store.save_doc("memories", {
            "id": mem_id,
            "person_id": person_id,
            "claim": "New claim",
            "status": "proposed",
        })

        self.client.post(
            f"/api/memories/{mem_id}/resolve-conflict",
            json={"action": "replace_existing", "existing_memory_id": target_id},
        )

        audit_events = await store.all_docs("audit_events")
        actions = [a.get("action") for a in audit_events]
        self.assertIn("conflict_resolved_replace", actions)
