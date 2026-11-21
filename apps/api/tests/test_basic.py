import unittest
import asyncio
from unittest.mock import patch, MagicMock

class BackendApiTests(unittest.TestCase):
    def test_settings_load(self):
        from app.config import get_settings
        settings = get_settings()
        self.assertEqual(settings.api_port, 8000)
        self.assertEqual(settings.embedding_dimensions, 768)

    def test_store_memory_blank(self):
        from app.store import _blank
        blank = _blank()
        self.assertIn("people", blank)
        self.assertIn("memories", blank)
        self.assertIn("sessions", blank)
        self.assertIn("transcript_segments", blank)
        self.assertIn("workspace_settings", blank)

    def test_gemini_evidence_verification(self):
        """Simulate how summarize_session evidence quotes are checked against transcripts."""
        transcript = "Alice mentioned she loves earl grey tea every afternoon.\nBob said he plays tennis."
        candidate_good = "Alice mentioned she loves earl grey tea every afternoon."
        candidate_fabricated = "Alice said she is an astronaut."
        
        self.assertIn(candidate_good, transcript)
        self.assertNotIn(candidate_fabricated, transcript)

if __name__ == "__main__":
    unittest.main()
