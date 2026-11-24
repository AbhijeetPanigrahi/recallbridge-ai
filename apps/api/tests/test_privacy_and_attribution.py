import unittest
from unittest.mock import patch, AsyncMock
from uuid import uuid4
from fastapi.testclient import TestClient
from app.main import app
from app.auth import create_access_token
import app.main as main_mod

class PrivacyAndAttributionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        token = create_access_token({"sub": "dev_user", "email": "demo@example.com", "workspace_id": "local-dev"})
        cls.client = TestClient(app, headers={"Authorization": f"Bearer {token}"})

    def test_finalize_transcript_opt_in_false(self):
        """When save_transcript=False, segments are NOT stored in database."""
        # Create an active consented session
        sess_resp = self.client.post("/api/sessions", json={
            "participant_person_ids": [],
            "recording_consent": True,
            "transcript_saved": False
        })
        self.assertEqual(sess_resp.status_code, 200)
        session_id = sess_resp.json()["id"]

        mock_result = {
            "summary": "Alice and Bob discussed weekend hiking.",
            "candidate_memories": [
                {
                    "claim": "Alice enjoys hiking on Saturdays.",
                    "category": "preference",
                    "person_name_mentioned": "Alice",
                    "evidence_quote": "I really enjoy hiking on Saturdays.",
                    "evidence_segment_index": 0,
                    "sensitivity": "ordinary"
                }
            ]
        }

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = mock_result

            fin_resp = self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [
                    {"text": "I really enjoy hiking on Saturdays.", "start_ms": 0, "end_ms": 1000}
                ],
                "participant_person_ids": [],
                "save_transcript": False
            })

            self.assertEqual(fin_resp.status_code, 200)
            data = fin_resp.json()
            self.assertFalse(data["transcript_saved"])

            # Verify session details
            detail_resp = self.client.get(f"/api/sessions/{session_id}")
            self.assertEqual(detail_resp.status_code, 200)
            sess_detail = detail_resp.json()
            self.assertFalse(sess_detail["transcript_saved"])
            self.assertEqual(len(sess_detail["transcript_segments"]), 0)

    def test_finalize_transcript_opt_in_true(self):
        """When save_transcript=True, transcript segments are stored."""
        sess_resp = self.client.post("/api/sessions", json={
            "participant_person_ids": [],
            "recording_consent": True,
            "transcript_saved": False
        })
        session_id = sess_resp.json()["id"]

        mock_result = {
            "summary": "Discussion about gardening.",
            "candidate_memories": []
        }

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = mock_result

            fin_resp = self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [
                    {"text": "I planted some tomatoes this morning.", "start_ms": 0, "end_ms": 1000}
                ],
                "participant_person_ids": [],
                "save_transcript": True
            })

            self.assertEqual(fin_resp.status_code, 200)
            data = fin_resp.json()
            self.assertTrue(data["transcript_saved"])

            # Verify session details has segments
            detail_resp = self.client.get(f"/api/sessions/{session_id}")
            self.assertEqual(detail_resp.status_code, 200)
            sess_detail = detail_resp.json()
            self.assertTrue(sess_detail["transcript_saved"])
            self.assertEqual(len(sess_detail["transcript_segments"]), 1)
            self.assertEqual(sess_detail["transcript_segments"][0]["text"], "I planted some tomatoes this morning.")

    def test_finalize_default_workspace_setting_disabled(self):
        """When save_transcript is omitted and workspace setting is False, transcripts are discarded."""
        # Ensure workspace setting is False
        self.client.patch("/api/settings", json={"save_full_transcript_by_default": False})

        sess_resp = self.client.post("/api/sessions", json={
            "participant_person_ids": [],
            "recording_consent": True,
            "transcript_saved": False
        })
        session_id = sess_resp.json()["id"]

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = {"summary": "Brief talk.", "candidate_memories": []}

            fin_resp = self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [
                    {"text": "Quick conversation without saving transcript.", "start_ms": 0, "end_ms": 1000}
                ],
                "participant_person_ids": []
                # save_transcript omitted
            })
            self.assertEqual(fin_resp.status_code, 200)
            self.assertFalse(fin_resp.json()["transcript_saved"])

            detail_resp = self.client.get(f"/api/sessions/{session_id}")
            self.assertFalse(detail_resp.json()["transcript_saved"])
            self.assertEqual(len(detail_resp.json()["transcript_segments"]), 0)

    def test_no_automatic_attribution_to_single_participant(self):
        """SEC-02: Even with exactly one participant, extracted memories must NOT auto-attribute to them."""
        # Create an enrolled person
        p_resp = self.client.post("/api/people", json={
            "display_name": f"TestParticipant_{uuid4().hex[:6]}",
            "relationship": "Colleague",
            "consent_granted": True
        })
        person_id = p_resp.json()["id"]

        # Create session with this single participant
        sess_resp = self.client.post("/api/sessions", json={
            "participant_person_ids": [person_id],
            "recording_consent": True,
            "transcript_saved": False
        })
        session_id = sess_resp.json()["id"]

        # Gemini extracts a claim where person_name_mentioned is empty or doesn't match
        mock_result = {
            "summary": "Spoke about tea.",
            "candidate_memories": [
                {
                    "claim": "Likes ginger in their chai.",
                    "category": "preference",
                    "person_name_mentioned": "",
                    "evidence_quote": "I like ginger in chai.",
                    "evidence_segment_index": 0,
                    "sensitivity": "ordinary"
                }
            ]
        }

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = mock_result

            fin_resp = self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [
                    {"text": "I like ginger in chai.", "start_ms": 0, "end_ms": 1000}
                ],
                "participant_person_ids": [person_id]
            })

            self.assertEqual(fin_resp.status_code, 200)
            proposed = fin_resp.json()["proposed_memories"]
            self.assertEqual(len(proposed), 1)
            # Crucial assertion: person_id must be None!
            self.assertIsNone(proposed[0]["person_id"])

    def test_no_automatic_attribution_even_when_name_mentioned(self):
        """SEC-02: Mentioning a name in conversation leaves person_id=None (name stored as suggestion only)."""
        p_resp = self.client.post("/api/people", json={
            "display_name": "Priya Sharma",
            "relationship": "Niece",
            "consent_granted": True
        })
        person_id = p_resp.json()["id"]

        sess_resp = self.client.post("/api/sessions", json={
            "participant_person_ids": [person_id],
            "recording_consent": True,
            "transcript_saved": False
        })
        session_id = sess_resp.json()["id"]

        mock_result = {
            "summary": "Talking about Priya Sharma.",
            "candidate_memories": [
                {
                    "claim": "Priya Sharma graduated last week.",
                    "category": "important_event",
                    "person_name_mentioned": "Priya Sharma",
                    "evidence_quote": "Priya Sharma graduated last week.",
                    "evidence_segment_index": 0,
                    "sensitivity": "ordinary"
                }
            ]
        }

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = mock_result

            fin_resp = self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [
                    {"text": "Priya Sharma graduated last week.", "start_ms": 0, "end_ms": 1000}
                ],
                "participant_person_ids": [person_id]
            })

            self.assertEqual(fin_resp.status_code, 200)
            proposed = fin_resp.json()["proposed_memories"]
            self.assertEqual(len(proposed), 1)
            # person_id must be None; person_name_mentioned is suggestion only
            self.assertIsNone(proposed[0]["person_id"])
            self.assertEqual(proposed[0]["person_name_mentioned"], "Priya Sharma")

    def test_manual_person_assignment_during_approval(self):
        """SEC-02: Manual person assignment via PATCH /api/memories/{id}."""
        p_resp = self.client.post("/api/people", json={
            "display_name": f"Assignee_{uuid4().hex[:6]}",
            "relationship": "Friend",
            "consent_granted": True
        })
        person_id = p_resp.json()["id"]

        # Create unassigned memory
        m_resp = self.client.post("/api/memories", json={
            "claim": "Loves pistachio ice cream.",
            "person_id": None,
            "category": "preference",
            "source_type": "user_entered",
            "status": "proposed"
        })
        mem_id = m_resp.json()["id"]
        self.assertIsNone(m_resp.json()["person_id"])

        # Review & Approve while assigning person_id
        patch_resp = self.client.patch(f"/api/memories/{mem_id}", json={
            "status": "approved",
            "person_id": person_id
        })
        self.assertEqual(patch_resp.status_code, 200)
        self.assertEqual(patch_resp.json()["status"], "approved")
        self.assertEqual(patch_resp.json()["person_id"], person_id)

        # Context endpoint should now include this approved memory
        ctx_resp = self.client.get(f"/api/people/{person_id}/context")
        self.assertEqual(ctx_resp.status_code, 200)
        facts = ctx_resp.json()["facts"]
        self.assertTrue(any(f["id"] == mem_id for f in facts))

    def test_discard_session_removes_unapproved_content(self):
        """SEC-01: Discarding/deleting a session permanently deletes session and proposed memories."""
        sess_resp = self.client.post("/api/sessions", json={
            "participant_person_ids": [],
            "recording_consent": True,
            "transcript_saved": False
        })
        session_id = sess_resp.json()["id"]

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = {
                "summary": "To be discarded.",
                "candidate_memories": [
                    {
                        "claim": "Temporary unapproved detail.",
                        "category": "other",
                        "person_name_mentioned": "",
                        "evidence_quote": "Temporary unapproved detail.",
                        "evidence_segment_index": 0,
                        "sensitivity": "ordinary"
                    }
                ]
            }

            fin_resp = self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [
                    {"text": "Temporary unapproved detail.", "start_ms": 0, "end_ms": 1000}
                ],
                "participant_person_ids": []
            })
            proposed_id = fin_resp.json()["proposed_memories"][0]["id"]

        # Delete session
        del_resp = self.client.delete(f"/api/sessions/{session_id}")
        self.assertEqual(del_resp.status_code, 200)

        # Verify session is gone
        sess_get = self.client.get(f"/api/sessions/{session_id}")
        self.assertEqual(sess_get.status_code, 404)

        # Verify proposed memory was cascaded/purged
        mem_get = self.client.get(f"/api/memories/{proposed_id}")
        self.assertEqual(mem_get.status_code, 404)

if __name__ == "__main__":
    unittest.main()
