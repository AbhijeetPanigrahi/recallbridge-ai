# Privacy and safety

RecallBridge AI is an experimental memory-support prototype. It is not a medical device, diagnostic product, emergency service, or clinically validated care system.

## Current data behavior

- The API runs in an explicitly configured, single-user local development workspace. It binds to `127.0.0.1` by default. It is not suitable for deployment or shared use.
- With `DEMO_MODE=true` and no MongoDB URI, structured records are written to `apps/api/data/local-workspace.json`. This file is ignored by Git. A MongoDB URI stores records in the configured database, still under a fixed local development workspace.
- Person profile creation requires the user to affirm that the person has consented. Face enrollment is not implemented; no biometric template is captured or stored.
- Starting a session requires a separate recording-consent checkbox. After an API readiness check, the browser asks for microphone access and streams mono 16 kHz PCM to the backend only while the session is active. The backend forwards audio to Gemini Live using a backend-only key. Without the key, no microphone access is requested and the WebSocket returns an unavailable state.
- Raw audio and caption segments are not persisted. Final captions live only in the open browser screen; closing it discards them.
- User-entered memory facts are approved only after the explicit save action. Search filters to approved, non-deleted records and uses keyword matching. No model generates facts.
- Deleting a person removes their profile and linked memories. Revoking consent clears face templates and disables the consent association. Memory deletion removes the record immediately from search.
- Minimal audit events capture memory review state changes without transcript content.

## Integration gates

Before face processing, add a locally hosted model with verified package and weight licences, client-only frame processing, model/version metadata, quality checks, uncertainty handling, and stable-match filtering. Never use face matching as authentication.

Before sending audio or transcript data to Gemini, provide informed consent, display an active recording indicator and stop control, keep API keys on the backend, review current provider data terms for the selected account tier, and implement transient processing and deletion. Live transcription does not provide speaker diarization; batch diarization must be a separate explicit upload action, and labels must not be mapped to identities automatically.

Authentication, signed sessions, workspace membership, authorization checks, caregiver permissions, export, and deletion verification are not implemented. The backend refuses production startup until authentication and workspace authorization exist. Do not use real personal or sensitive data in this prototype.
