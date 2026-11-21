# 3–5 minute prototype walkthrough

This walkthrough demonstrates implemented local data workflows only. It does not claim real face recognition or live transcription.

1. Start the API and web app from the README. The home page reports **DEMO DATA · LOCAL MODE** only when local demo mode is active. Caption status should say not connected.
2. Open **People** and add a consenting synthetic profile such as Priya. This creates a profile, not face enrollment.
3. Open **Memories** and save a directly confirmed example such as “Priya likes her masala chai with extra ginger.” It is approved only because the owner explicitly saved it.
4. Search “extra ginger.” Confirm the result includes the approved fact and identifies keyword fallback.
5. Delete the memory or profile and show it is removed from search.
6. Open **Live assistant**. Without `GEMINI_API_KEY`, show that microphone access is not requested and captions are unavailable. With a configured key and consenting speakers, check the recording notice, start the session, and say “I like my masala chai with extra ginger” to demonstrate genuine live captions; stop and confirm captions remain only on the open page.

Optional synthetic seed: run `python scripts/seed_demo_data.py` after copying the API env file. Every seeded record has `demo_data: true` and the UI has a local demo badge.

If the API or database is unavailable, show the truthful connection error. If Gemini is unavailable, show the provider error and do not present cached or generated text as live transcription.
