# API contract (implemented subset)

All routes currently serve the explicitly gated, single-user local development workspace. Authentication, caregiver roles, and multi-tenant authorization are not implemented; production startup is blocked.

Base URL: `http://localhost:8000`

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Safe storage, Gemini, and search status |
| GET / POST | `/api/people` | List / create a consented profile |
| DELETE | `/api/people/{id}` | Delete profile and linked memories |
| POST | `/api/people/{id}/revoke-consent` | Revoke consent and clear templates |
| GET | `/api/memories?status=approved` | List, optionally filtered by status/person |
| POST | `/api/memories` | Add a directly user-entered fact; transcript facts are rejected pending verified finalize flow |
| PATCH / DELETE | `/api/memories/{id}` | Review status / delete fact |
| POST | `/api/memories/search` | Approved-only keyword fallback with provenance fields |
| GET / POST | `/api/sessions` | List / start a consented session record |
| POST | `/api/sessions/{id}/stop` | Stop a session record |
| WS | `/ws/transcription` | With a configured key, relays bounded mono PCM for a valid consented session; without a key returns `PROVIDER_UNAVAILABLE` before processing audio |

Errors currently use FastAPI's `detail` field; a uniform `{error:{code,message,request_id}}` envelope remains to be added.

Example profile:

```powershell
Invoke-RestMethod http://localhost:8000/api/people -Method Post -ContentType 'application/json' -Body '{"display_name":"Priya","relationship":"Niece","preferred_language":"en","notes":"","consent_granted":true}'
```

Do not put secrets, face descriptors, or transcript text in URLs. The WebSocket is intentionally unavailable until authenticated provider streaming is implemented.
