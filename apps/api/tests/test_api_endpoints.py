import unittest
from fastapi.testclient import TestClient
from app.main import app
from app.auth import create_access_token
import app.store as store

class ApiEndpointTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        token = create_access_token({"sub": "dev_user", "email": "demo@example.com", "workspace_id": "local-dev"})
        cls.client = TestClient(app, headers={"Authorization": f"Bearer {token}"})

    def test_health(self):
        resp = self.client.get("/api/health")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "ok")

    def test_settings_flow(self):
        resp = self.client.get("/api/settings")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertIn("face_match_threshold", data)
        self.assertIn("save_full_transcript_by_default", data)

        patch_resp = self.client.patch("/api/settings", json={"face_match_threshold": 0.58})
        self.assertEqual(patch_resp.status_code, 200)
        self.assertEqual(patch_resp.json()["face_match_threshold"], 0.58)

    def test_memories_crud_and_search(self):
        # Create memory
        create_resp = self.client.post("/api/memories", json={
            "claim": "Alice prefers chamomile tea at night.",
            "category": "preference",
            "source_type": "user_entered",
            "status": "approved"
        })
        self.assertEqual(create_resp.status_code, 200)
        mem = create_resp.json()
        mem_id = mem["id"]

        # Get detail
        detail_resp = self.client.get(f"/api/memories/{mem_id}")
        self.assertEqual(detail_resp.status_code, 200)
        self.assertEqual(detail_resp.json()["claim"], "Alice prefers chamomile tea at night.")

        # Patch / Edit claim and category
        patch_resp = self.client.patch(f"/api/memories/{mem_id}", json={
            "claim": "Alice prefers organic chamomile tea at night.",
            "category": "routine"
        })
        self.assertEqual(patch_resp.status_code, 200)
        self.assertEqual(patch_resp.json()["claim"], "Alice prefers organic chamomile tea at night.")
        self.assertEqual(patch_resp.json()["category"], "routine")

        # Search
        search_resp = self.client.post("/api/memories/search", json={"query": "chamomile"})
        self.assertEqual(search_resp.status_code, 200)
        results = search_resp.json()["results"]
        self.assertTrue(any(r["id"] == mem_id for r in results))

        # Delete
        del_resp = self.client.delete(f"/api/memories/{mem_id}")
        self.assertEqual(del_resp.status_code, 200)

    def test_privacy_export(self):
        resp = self.client.get("/api/privacy/export")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertIn("counts", data)
        self.assertIn("memories", data)
        self.assertIn("sessions", data)

    def test_audit_events(self):
        resp = self.client.get("/api/audit-events")
        self.assertEqual(resp.status_code, 200)
        self.assertIsInstance(resp.json(), list)

if __name__ == "__main__":
    unittest.main()
