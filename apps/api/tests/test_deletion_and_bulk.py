import json
import os
import unittest
from pathlib import Path
from fastapi.testclient import TestClient

os.environ["DEMO_MODE"] = "true"

from app.main import app
import app.main as main_mod
from app.auth import create_access_token
from app import store


class DeletionAndBulkTests(unittest.TestCase):
    def setUp(self):
        self.orig_gemini_key = main_mod.settings.gemini_api_key
        main_mod.settings.gemini_api_key = "test-mock-key"
        self.data_dir = Path(__file__).resolve().parents[1] / "data"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.orig_data_file = store.DATA_FILE
        self.test_data_file = self.data_dir / "test-deletion-workspace.json"
        store.DATA_FILE = self.test_data_file

        blank = {
            "people": [],
            "memories": [],
            "sessions": [],
            "transcript_segments": [],
            "audit_events": [],
            "workspace_settings": [],
        }
        self.test_data_file.write_text(json.dumps(blank, indent=2), encoding="utf-8")
        token = create_access_token({"sub": "dev_user", "email": "demo@example.com", "workspace_id": "local-dev"})
        self.client = TestClient(app, headers={"Authorization": f"Bearer {token}"})

    def tearDown(self):
        main_mod.settings.gemini_api_key = self.orig_gemini_key

    def tearDown(self):
        store.DATA_FILE = self.orig_data_file
        if self.test_data_file.exists():
            try:
                self.test_data_file.unlink()
            except OSError:
                pass

    def test_01_single_person_deletion_cascades_face_memories_and_exclusive_sessions(self):
        """Deleting a person must remove face templates, linked memories, and exclusive sessions."""
        # Create person via API
        resp = self.client.post("/api/people", json={
            "display_name": "Alice Deletable",
            "relationship": "Coworker",
            "consent_granted": True,
        })
        self.assertEqual(resp.status_code, 200)
        p_id = resp.json()["id"]

        # Enroll face templates
        resp_face = self.client.post(f"/api/people/{p_id}/face-templates", json={
            "model_id": "face-api-ssd-mobilenetv1",
            "model_version": "1.0",
            "descriptors": [[0.1] * 128]
        })
        self.assertEqual(resp_face.status_code, 200)

        # Create linked memories (approved, proposed, rejected)
        resp_m1 = self.client.post("/api/memories", json={"claim": "Alice prefers tea", "person_id": p_id, "status": "approved", "category": "preference"})
        self.assertEqual(resp_m1.status_code, 200)
        m1_id = resp_m1.json()["id"]

        resp_m2 = self.client.post("/api/memories", json={"claim": "Alice lives in NY", "person_id": p_id, "status": "proposed", "category": "routine"})
        self.assertEqual(resp_m2.status_code, 200)
        m2_id = resp_m2.json()["id"]

        # Create unassigned memory (should NOT be deleted)
        resp_unassigned = self.client.post("/api/memories", json={"claim": "General office note", "status": "approved", "category": "other"})
        self.assertEqual(resp_unassigned.status_code, 200)
        m_unassigned_id = resp_unassigned.json()["id"]

        # Create exclusive session with Alice only (transcript_saved must be False at session start)
        resp_sess = self.client.post("/api/sessions", json={"participant_person_ids": [p_id], "recording_consent": True, "transcript_saved": False})
        self.assertEqual(resp_sess.status_code, 200)
        s_exclusive_id = resp_sess.json()["id"]

        # Finalize with segments and save_transcript=True
        self.client.post(f"/api/sessions/{s_exclusive_id}/finalize", json={
            "transcript_segments": [{"text": "Hello Alice", "speaker_label": "Alice Deletable"}],
            "save_transcript": True,
        })

        # Delete Alice via API
        resp_del = self.client.delete(f"/api/people/{p_id}")
        self.assertEqual(resp_del.status_code, 200)
        data = resp_del.json()
        self.assertTrue(data.get("deleted"))

        # Verify Alice is gone
        resp_check = self.client.get(f"/api/people/{p_id}")
        self.assertEqual(resp_check.status_code, 404)

        # Verify linked memories are gone
        resp_mems = self.client.get("/api/memories")
        mem_ids = {m["id"] for m in resp_mems.json()}
        self.assertNotIn(m1_id, mem_ids)
        self.assertNotIn(m2_id, mem_ids)
        self.assertIn(m_unassigned_id, mem_ids)

        # Verify exclusive session was cascade deleted
        resp_sess_check = self.client.get(f"/api/sessions/{s_exclusive_id}")
        self.assertEqual(resp_sess_check.status_code, 404)

    def test_02_single_person_deletion_preserves_and_redacts_shared_sessions(self):
        """Deleting a participant in a shared session must preserve session & redact participant name."""
        resp1 = self.client.post("/api/people", json={"display_name": "Bob", "relationship": "Friend", "consent_granted": True})
        p1_id = resp1.json()["id"]
        resp2 = self.client.post("/api/people", json={"display_name": "Charlie", "relationship": "Colleague", "consent_granted": True})
        p2_id = resp2.json()["id"]

        # Shared session (transcript_saved=False initially)
        resp_sess = self.client.post("/api/sessions", json={"participant_person_ids": [p1_id, p2_id], "recording_consent": True, "transcript_saved": False})
        self.assertEqual(resp_sess.status_code, 200)
        s_id = resp_sess.json()["id"]

        self.client.post(f"/api/sessions/{s_id}/finalize", json={
            "transcript_segments": [
                {"text": "Hi from Bob", "speaker_label": "Bob"},
                {"text": "Hi from Charlie", "speaker_label": "Charlie"},
            ],
            "save_transcript": True,
        })

        # Delete Bob
        resp_del = self.client.delete(f"/api/people/{p1_id}")
        self.assertEqual(resp_del.status_code, 200)

        # Shared session still exists
        resp_get = self.client.get(f"/api/sessions/{s_id}")
        self.assertEqual(resp_get.status_code, 200)
        sess = resp_get.json()
        self.assertNotIn(p1_id, sess["participant_person_ids"])
        self.assertIn(p2_id, sess["participant_person_ids"])

        # Check transcript redaction
        segments = sess.get("transcript_segments", [])
        self.assertEqual(len(segments), 2)
        bob_seg = next(s for s in segments if s["text"] == "Hi from Bob")
        self.assertEqual(bob_seg["speaker_label"], "Former Participant")
        charlie_seg = next(s for s in segments if s["text"] == "Hi from Charlie")
        self.assertEqual(charlie_seg["speaker_label"], "Charlie")

    def test_03_bulk_delete_people(self):
        """POST /api/people/bulk-delete should delete selected people and return accurate summary."""
        p1 = self.client.post("/api/people", json={"display_name": "User 1", "relationship": "Friend", "consent_granted": True}).json()["id"]
        p2 = self.client.post("/api/people", json={"display_name": "User 2", "relationship": "Friend", "consent_granted": True}).json()["id"]
        p3 = self.client.post("/api/people", json={"display_name": "User 3", "relationship": "Friend", "consent_granted": True}).json()["id"]

        self.client.post("/api/memories", json={"claim": "Fact 1", "person_id": p1, "status": "approved", "category": "routine"})
        self.client.post("/api/memories", json={"claim": "Fact 2", "person_id": p2, "status": "approved", "category": "routine"})
        self.client.post("/api/memories", json={"claim": "Fact 3", "person_id": p3, "status": "approved", "category": "routine"})

        resp = self.client.post("/api/people/bulk-delete", json={
            "person_ids": [p1, p2],
            "confirm": True
        })
        self.assertEqual(resp.status_code, 200)
        res = resp.json()
        self.assertTrue(res["success"])
        self.assertEqual(res["deleted_people_count"], 2)
        self.assertEqual(res["deleted_memories_count"], 2)

        # User 3 remains untouched
        self.assertEqual(self.client.get(f"/api/people/{p1}").status_code, 404)
        self.assertEqual(self.client.get(f"/api/people/{p2}").status_code, 404)
        self.assertEqual(self.client.get(f"/api/people/{p3}").status_code, 200)

    def test_04_bulk_delete_memories_and_cleanup_supersession(self):
        """POST /api/memories/bulk-delete should remove memories and clean dangling references."""
        p_id = self.client.post("/api/people", json={"display_name": "Dave", "relationship": "Colleague", "consent_granted": True}).json()["id"]
        m_old_id = self.client.post("/api/memories", json={"claim": "Lives in Bangalore", "person_id": p_id, "status": "approved", "category": "routine"}).json()["id"]
        m_new_id = self.client.post("/api/memories", json={
            "claim": "Lives in Mumbai",
            "person_id": p_id,
            "status": "approved",
            "category": "routine",
            "supersedes_memory_id": m_old_id
        }).json()["id"]

        self.client.patch(f"/api/memories/{m_old_id}", json={"status": "approved"})

        # Bulk delete the new memory
        resp = self.client.post("/api/memories/bulk-delete", json={
            "memory_ids": [m_new_id],
            "confirm": True
        })
        self.assertEqual(resp.status_code, 200)
        res = resp.json()
        self.assertTrue(res["success"])
        self.assertEqual(res["deleted_count"], 1)

        # Check that m_old no longer has a dangling superseded_by_memory_id
        old_mem = self.client.get(f"/api/memories").json()
        old_match = next((m for m in old_mem if m["id"] == m_old_id), None)
        self.assertIsNotNone(old_match)
        self.assertIsNone(old_match.get("superseded_by_memory_id"))

    def test_05_bulk_delete_sessions(self):
        """POST /api/sessions/bulk-delete should remove sessions and their transcript segments."""
        s1_id = self.client.post("/api/sessions", json={"recording_consent": True, "transcript_saved": False}).json()["id"]
        s2_id = self.client.post("/api/sessions", json={"recording_consent": True, "transcript_saved": False}).json()["id"]

        self.client.post(f"/api/sessions/{s1_id}/finalize", json={
            "transcript_segments": [{"text": "Seg 1", "speaker_label": "Speaker 1"}],
            "save_transcript": True
        })
        self.client.post(f"/api/sessions/{s2_id}/finalize", json={
            "transcript_segments": [{"text": "Seg 2", "speaker_label": "Speaker 2"}],
            "save_transcript": True
        })

        resp = self.client.post("/api/sessions/bulk-delete", json={
            "session_ids": [s1_id],
            "confirm": True
        })
        self.assertEqual(resp.status_code, 200)
        res = resp.json()
        self.assertTrue(res["success"])
        self.assertEqual(res["deleted_sessions_count"], 1)
        self.assertEqual(res["deleted_segments_count"], 1)

        self.assertEqual(self.client.get(f"/api/sessions/{s1_id}").status_code, 404)
        self.assertEqual(self.client.get(f"/api/sessions/{s2_id}").status_code, 200)

    def test_06_delete_all_requires_confirm(self):
        """Bulk delete endpoints must reject delete_all when confirm=False."""
        resp = self.client.post("/api/people/bulk-delete", json={
            "delete_all": True,
            "confirm": False
        })
        self.assertEqual(resp.status_code, 400)

        resp2 = self.client.post("/api/memories/bulk-delete", json={
            "delete_all": True,
            "confirm": False
        })
        self.assertEqual(resp2.status_code, 400)

        resp3 = self.client.post("/api/sessions/bulk-delete", json={
            "delete_all": True,
            "confirm": False
        })
        self.assertEqual(resp3.status_code, 400)


if __name__ == "__main__":
    unittest.main()
