import json
import os
import unittest
from pathlib import Path
from unittest.mock import patch, AsyncMock
from types import SimpleNamespace
from fastapi.testclient import TestClient

os.environ["DEMO_MODE"] = "true"

from app.main import app
from app.auth import create_access_token
import app.main as main_mod
from app import store
from app.services.diarization_service import diarize_transcript, fallback_turn_diarizer


class MultiPersonAndDiarizationTests(unittest.TestCase):
    def setUp(self):
        self.data_dir = Path(__file__).resolve().parents[1] / "data"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.orig_data_file = store.DATA_FILE
        self.test_data_file = self.data_dir / "test-multi-person-workspace.json"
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
        store.DATA_FILE = self.orig_data_file
        if self.test_data_file.exists():
            try:
                self.test_data_file.unlink()
            except OSError:
                pass

    def test_01_fallback_turn_diarizer_separates_speakers_on_time_gaps(self):
        """Fallback diarizer correctly switches speaker turn on temporal pauses (>1500ms)."""
        segments = [
            {"text": "Hello, how are you doing today?", "start_ms": 0, "end_ms": 1000},
            {"text": "I am doing well, thank you.", "start_ms": 3000, "end_ms": 4000},  # gap: 2000ms > 1500ms
            {"text": "Did you move to Mumbai recently?", "start_ms": 4500, "end_ms": 5500},  # gap: 500ms <= 1500ms
            {"text": "Yes, I moved there last month.", "start_ms": 8000, "end_ms": 9000},  # gap: 2500ms > 1500ms
        ]
        result = fallback_turn_diarizer(segments)
        diarized = result["segments"]
        speakers = result["speakers"]

        self.assertEqual(len(diarized), 4)
        self.assertEqual(diarized[0]["speaker_id"], "Speaker 1")
        self.assertEqual(diarized[1]["speaker_id"], "Speaker 2")
        self.assertEqual(diarized[2]["speaker_id"], "Speaker 2")
        self.assertEqual(diarized[3]["speaker_id"], "Speaker 1")
        self.assertIn("Speaker 1", speakers)
        self.assertIn("Speaker 2", speakers)

    def test_02_fallback_turn_diarizer_handles_single_and_turn_markers(self):
        """Fallback diarizer handles single utterances and response markers."""
        single = fallback_turn_diarizer([{"text": "Solo talk", "start_ms": 0, "end_ms": 500}])
        self.assertEqual(single["speakers"], ["Speaker 1"])
        self.assertEqual(single["segments"][0]["speaker_id"], "Speaker 1")

        turns = [
            {"text": "Are you ready for the meeting?", "start_ms": 0, "end_ms": 1000},
            {"text": "Yes, let's start now.", "start_ms": 1200, "end_ms": 2000},  # response marker 'Yes'
        ]
        res = fallback_turn_diarizer(turns)
        self.assertEqual(res["segments"][0]["speaker_id"], "Speaker 1")
        self.assertEqual(res["segments"][1]["speaker_id"], "Speaker 2")

    async def _run_diarize_no_key(self):
        dummy_settings = SimpleNamespace(gemini_api_key=None, gemini_text_model="gemini-2.5-flash")
        segments = [
            {"text": "Good morning.", "start_ms": 0, "end_ms": 1000},
            {"text": "Good morning, nice to see you.", "start_ms": 3000, "end_ms": 4000},
        ]
        return await diarize_transcript(segments, dummy_settings)

    def test_03_diarize_transcript_service_integration(self):
        """diarize_transcript returns speakers list and speaker-labeled segments."""
        import asyncio
        res = asyncio.run(self._run_diarize_no_key())
        speakers = res["speakers"]
        diarized = res["segments"]
        self.assertIn("Speaker 1", speakers)
        self.assertIn("Speaker 2", speakers)
        self.assertEqual(len(diarized), 2)
        self.assertEqual(diarized[0]["speaker_id"], "Speaker 1")
        self.assertEqual(diarized[1]["speaker_id"], "Speaker 2")

    def test_04_finalize_with_speaker_mapping_attributes_memories(self):
        """Finalizing a session with speaker_mappings attributes facts according to mapped speaker."""
        # 1. Create person Rahul with consent
        p_resp = self.client.post("/api/people", json={
            "display_name": "Rahul Sharma",
            "relationship": "Colleague",
            "consent_granted": True,
        })
        self.assertEqual(p_resp.status_code, 200)
        rahul_id = p_resp.json()["id"]

        # 2. Create session
        sess_resp = self.client.post("/api/sessions", json={
            "participant_person_ids": [rahul_id],
            "recording_consent": True,
            "transcript_saved": False
        })
        self.assertEqual(sess_resp.status_code, 200)
        session_id = sess_resp.json()["id"]

        # Mock summarize_session output with multiple speakers
        mock_summary_res = {
            "summary": "Rahul and colleague discussed location and travel preferences.",
            "candidate_memories": [
                {
                    "claim": "Rahul lives in Mumbai.",
                    "category": "preference",
                    "speaker_id": "Speaker 1",
                    "evidence_quote": "I live in Mumbai now.",
                    "evidence_segment_index": 0,
                    "sensitivity": "ordinary"
                },
                {
                    "claim": "Unknown speaker loves cycling.",
                    "category": "preference",
                    "speaker_id": "Speaker 2",
                    "evidence_quote": "I really love cycling.",
                    "evidence_segment_index": 1,
                    "sensitivity": "ordinary"
                }
            ]
        }

        mock_diarize_res = {
            "segments": [
                {"text": "I live in Mumbai now.", "start_ms": 0, "end_ms": 1000, "speaker_id": "Speaker 1", "speaker_label": "Speaker 1"},
                {"text": "I really love cycling.", "start_ms": 3000, "end_ms": 4000, "speaker_id": "Speaker 2", "speaker_label": "Speaker 2"}
            ],
            "speakers": ["Speaker 1", "Speaker 2"],
            "method": "mock"
        }

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch("app.services.diarization_service.diarize_transcript", new_callable=AsyncMock) as mock_diarize, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = mock_summary_res
            mock_diarize.return_value = mock_diarize_res

            fin_resp = self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [
                    {"text": "I live in Mumbai now.", "start_ms": 0, "end_ms": 1000},
                    {"text": "I really love cycling.", "start_ms": 3000, "end_ms": 4000}
                ],
                "participant_person_ids": [rahul_id],
                "save_transcript": True,
                "speaker_mappings": {
                    "Speaker 1": rahul_id,
                    "Speaker 2": None  # Unmapped
                }
            })

            self.assertEqual(fin_resp.status_code, 200)
            fin_data = fin_resp.json()
            self.assertIn("Speaker 1", fin_data["speakers"])
            self.assertEqual(fin_data["speaker_mappings"]["Speaker 1"], rahul_id)
            self.assertIsNone(fin_data["speaker_mappings"]["Speaker 2"])

            # Verify memory attributions
            proposed = fin_data["proposed_memories"]
            self.assertEqual(len(proposed), 2)

            m_speaker1 = next(m for m in proposed if m["speaker_id"] == "Speaker 1")
            m_speaker2 = next(m for m in proposed if m["speaker_id"] == "Speaker 2")

            # Speaker 1 was mapped to Rahul -> person_id should be rahul_id
            self.assertEqual(m_speaker1["person_id"], rahul_id)

            # Speaker 2 was unmapped -> person_id must be None (unassigned candidate)
            self.assertIsNone(m_speaker2["person_id"])

            # Verify transcript segments in session detail have correct speaker labels
            detail_resp = self.client.get(f"/api/sessions/{session_id}")
            self.assertEqual(detail_resp.status_code, 200)
            detail = detail_resp.json()
            segs = detail["transcript_segments"]
            self.assertEqual(len(segs), 2)
            self.assertEqual(segs[0]["speaker_id"], "Speaker 1")
            self.assertEqual(segs[0]["speaker_label"], "Rahul Sharma")
            self.assertEqual(segs[1]["speaker_id"], "Speaker 2")
            self.assertEqual(segs[1]["speaker_label"], "Speaker 2")

    def test_05_updating_speaker_mappings_reattributes_memories_and_labels(self):
        """PATCH /api/sessions/{id}/speaker-mappings dynamically re-attributes memories and re-labels segments."""
        # 1. Create two enrolled persons: Priya and Vikram with consent
        p1 = self.client.post("/api/people", json={"display_name": "Priya Patel", "relationship": "Friend", "consent_granted": True}).json()
        p2 = self.client.post("/api/people", json={"display_name": "Vikram Singh", "relationship": "Brother", "consent_granted": True}).json()
        priya_id = p1["id"]
        vikram_id = p2["id"]

        # 2. Create session and finalize with Speaker 1 mapped to Priya, Speaker 2 unmapped
        sess = self.client.post("/api/sessions", json={"recording_consent": True, "transcript_saved": False}).json()
        session_id = sess["id"]

        mock_summary = {
            "summary": "Discussion about food and photography.",
            "candidate_memories": [
                {
                    "claim": "Likes spicy North Indian cuisine.",
                    "category": "preference",
                    "speaker_id": "Speaker 1",
                    "evidence_quote": "I prefer North Indian cuisine.",
                    "evidence_segment_index": 0,
                    "sensitivity": "ordinary"
                },
                {
                    "claim": "Enjoys landscape photography.",
                    "category": "preference",
                    "speaker_id": "Speaker 2",
                    "evidence_quote": "I enjoy landscape photography.",
                    "evidence_segment_index": 1,
                    "sensitivity": "ordinary"
                }
            ]
        }

        mock_diarize = {
            "segments": [
                {"text": "I prefer North Indian cuisine.", "start_ms": 0, "end_ms": 1000, "speaker_id": "Speaker 1", "speaker_label": "Speaker 1"},
                {"text": "I enjoy landscape photography.", "start_ms": 2500, "end_ms": 3500, "speaker_id": "Speaker 2", "speaker_label": "Speaker 2"}
            ],
            "speakers": ["Speaker 1", "Speaker 2"],
            "method": "mock"
        }

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch("app.services.diarization_service.diarize_transcript", new_callable=AsyncMock) as mock_d, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = mock_summary
            mock_d.return_value = mock_diarize

            self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [
                    {"text": "I prefer North Indian cuisine.", "start_ms": 0, "end_ms": 1000},
                    {"text": "I enjoy landscape photography.", "start_ms": 2500, "end_ms": 3500}
                ],
                "save_transcript": True,
                "speaker_mappings": {
                    "Speaker 1": priya_id,
                    "Speaker 2": None
                }
            })

        # 3. Now update speaker mappings: map Speaker 2 to Vikram, and change Speaker 1 to Unidentified
        patch_resp = self.client.patch(f"/api/sessions/{session_id}/speaker-mappings", json={
            "speaker_mappings": {
                "Speaker 1": None,
                "Speaker 2": vikram_id
            }
        })
        self.assertEqual(patch_resp.status_code, 200)
        patch_data = patch_resp.json()
        self.assertEqual(patch_data["session_id"], session_id)
        self.assertEqual(patch_data["speaker_mappings"]["Speaker 2"], vikram_id)
        self.assertIsNone(patch_data["speaker_mappings"]["Speaker 1"])

        # 4. Verify updated memory attributions
        updated_memories = patch_data["updated_memories"]
        m1 = next(m for m in updated_memories if m["speaker_id"] == "Speaker 1")
        m2 = next(m for m in updated_memories if m["speaker_id"] == "Speaker 2")

        # Speaker 1 unmapped -> person_id is None
        self.assertIsNone(m1["person_id"])

        # Speaker 2 mapped to Vikram -> person_id is vikram_id
        self.assertEqual(m2["person_id"], vikram_id)

        # 5. Verify transcript segments updated
        detail = self.client.get(f"/api/sessions/{session_id}").json()
        segs = detail["transcript_segments"]
        self.assertEqual(segs[0]["speaker_label"], "Speaker 1")
        self.assertEqual(segs[1]["speaker_label"], "Vikram Singh")

    def test_06_unmapped_speaker_produces_unassigned_candidate(self):
        """Memories spoken by unmapped speakers strictly stay person_id = None."""
        sess = self.client.post("/api/sessions", json={"recording_consent": True, "transcript_saved": False}).json()
        session_id = sess["id"]

        mock_summary = {
            "summary": "Short chat.",
            "candidate_memories": [
                {
                    "claim": "Attended University of Delhi.",
                    "category": "relationship",
                    "speaker_id": "Speaker 2",
                    "evidence_quote": "I attended University of Delhi.",
                    "evidence_segment_index": 0,
                    "sensitivity": "ordinary"
                }
            ]
        }

        mock_diarize = {
            "segments": [
                {"text": "I attended University of Delhi.", "start_ms": 0, "end_ms": 1000, "speaker_id": "Speaker 2", "speaker_label": "Speaker 2"}
            ],
            "speakers": ["Speaker 2"],
            "method": "mock"
        }

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch("app.services.diarization_service.diarize_transcript", new_callable=AsyncMock) as mock_d, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = mock_summary
            mock_d.return_value = mock_diarize

            fin = self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [
                    {"text": "I attended University of Delhi.", "start_ms": 0, "end_ms": 1000}
                ],
                "save_transcript": True,
                "speaker_mappings": {}  # No mappings provided
            }).json()

            mem = fin["proposed_memories"][0]
            self.assertEqual(mem["speaker_id"], "Speaker 2")
            self.assertIsNone(mem["person_id"])

    def test_07_speaker_mapping_triggers_memory_conflict_check(self):
        """When a speaker mapping changes, conflict detection runs against the newly assigned person."""
        # 1. Create person Rohan with consent
        rohan = self.client.post("/api/people", json={"display_name": "Rohan Verma", "consent_granted": True}).json()
        rohan_id = rohan["id"]

        # 2. Add an approved memory for Rohan: lives in Pune
        self.client.post("/api/memories", json={
            "person_id": rohan_id,
            "category": "preference",
            "claim": "Rohan lives in Pune.",
            "source_type": "manual",
            "status": "approved",
            "confidence_score": 1.0
        })

        # 3. Create session where Speaker 1 says they moved to Bengaluru
        sess = self.client.post("/api/sessions", json={"recording_consent": True, "transcript_saved": False}).json()
        session_id = sess["id"]

        mock_summary = {
            "summary": "Relocation chat.",
            "candidate_memories": [
                {
                    "claim": "Lives in Bengaluru.",
                    "category": "preference",
                    "speaker_id": "Speaker 1",
                    "evidence_quote": "I live in Bengaluru now.",
                    "evidence_segment_index": 0,
                    "sensitivity": "ordinary"
                }
            ]
        }

        mock_diarize = {
            "segments": [
                {"text": "I live in Bengaluru now.", "start_ms": 0, "end_ms": 1000, "speaker_id": "Speaker 1", "speaker_label": "Speaker 1"}
            ],
            "speakers": ["Speaker 1"],
            "method": "mock"
        }

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch("app.services.diarization_service.diarize_transcript", new_callable=AsyncMock) as mock_d, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = mock_summary
            mock_d.return_value = mock_diarize

            # Finalize initially unmapped
            fin = self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [{"text": "I live in Bengaluru now.", "start_ms": 0, "end_ms": 1000}],
                "save_transcript": True,
                "speaker_mappings": {"Speaker 1": None}
            }).json()

            # Initially unassigned -> conflict_status is none
            self.assertIsNone(fin["proposed_memories"][0]["person_id"])
            self.assertEqual(fin["proposed_memories"][0].get("conflict_status"), "none")

        # 4. Now map Speaker 1 to Rohan
        # Mock conflict service to return conflict with the existing Pune memory
        mock_conflict_res = {
            "has_conflicts": True,
            "conflict_type": "contradiction",
            "conflicts": [{"existing_memory_id": "existing-1", "reason": "Pune vs Bengaluru"}],
        }

        with patch("app.services.memory_conflict_service.check_memory_conflicts", new_callable=AsyncMock) as mock_conf:
            mock_conf.return_value = mock_conflict_res

            patch_res = self.client.patch(f"/api/sessions/{session_id}/speaker-mappings", json={
                "speaker_mappings": {"Speaker 1": rohan_id}
            }).json()

            updated_m = patch_res["updated_memories"][0]
            self.assertEqual(updated_m["person_id"], rohan_id)
            # Conflict detection flagged potential conflict
            self.assertEqual(updated_m.get("conflict_status"), "potential")
            self.assertEqual(updated_m.get("conflict_type"), "contradiction")

    def test_08_transcript_persistence_opt_in_respected_with_speakers(self):
        """When save_transcript=False, speaker-diarized segments are discarded from database."""
        sess = self.client.post("/api/sessions", json={"recording_consent": True, "transcript_saved": False}).json()
        session_id = sess["id"]

        mock_summary = {
            "summary": "Brief meeting.",
            "candidate_memories": []
        }

        mock_diarize = {
            "segments": [
                {"text": "Speaker 1 segment.", "start_ms": 0, "end_ms": 1000, "speaker_id": "Speaker 1", "speaker_label": "Speaker 1"},
                {"text": "Speaker 2 segment.", "start_ms": 2000, "end_ms": 3000, "speaker_id": "Speaker 2", "speaker_label": "Speaker 2"}
            ],
            "speakers": ["Speaker 1", "Speaker 2"],
            "method": "mock"
        }

        with patch("app.services.gemini_service.summarize_session", new_callable=AsyncMock) as mock_sum, \
             patch("app.services.diarization_service.diarize_transcript", new_callable=AsyncMock) as mock_d, \
             patch.object(main_mod.settings, "gemini_api_key", "test-mock-key"):
            mock_sum.return_value = mock_summary
            mock_d.return_value = mock_diarize

            fin = self.client.post(f"/api/sessions/{session_id}/finalize", json={
                "transcript_segments": [
                    {"text": "Speaker 1 segment.", "start_ms": 0, "end_ms": 1000},
                    {"text": "Speaker 2 segment.", "start_ms": 2000, "end_ms": 3000}
                ],
                "save_transcript": False,
                "speaker_mappings": {"Speaker 1": None, "Speaker 2": None}
            }).json()

            # Transcript segments are returned for post-session review preview
            self.assertFalse(fin["transcript_saved"])
            self.assertEqual(len(fin["transcript_segments"]), 2)

            # But when queried from the database, segments are empty
            detail = self.client.get(f"/api/sessions/{session_id}").json()
            self.assertFalse(detail["transcript_saved"])
            self.assertEqual(len(detail["transcript_segments"]), 0)


if __name__ == "__main__":
    unittest.main()
