# Data model

The prototype stores `people`, `memories`, `sessions`, and minimal `audit_events`. Every record uses the fixed development `workspace_id=local-dev`; the browser cannot choose it. This is a development boundary, not authentication or tenant isolation.

| Collection | Current fields / purpose | Deletion |
| --- | --- | --- |
| people | display name, relationship, language, user-written notes, consent status/timestamp, face template list (currently empty), timestamps | hard delete; linked memories cascade |
| memories | claim, person, category, evidence excerpt, source type, status, timestamps | hard delete; immediately excluded from search |
| sessions | participant IDs, consent flag, status, timestamps, transcript/audio flags | metadata only; audio/transcript are not implemented |
| audit_events | action, memory entity, timestamp; no transcripts | minimal local audit |

MongoDB indexes are created at API startup for people workspace/deletion/name, memories workspace/status/deletion/person/date, sessions workspace/date, and audit workspace/date. The planned Atlas vector index is documented in [ATLAS_VECTOR_INDEX.md](ATLAS_VECTOR_INDEX.md); semantic search is not implemented. No user, workspace-membership, or caregiver collections exist yet. Production must remain disabled until identity and authorization are implemented.
