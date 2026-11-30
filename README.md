# RecallBridge AI 🧠✨

[![Live Demo](https://img.shields.io/badge/Live%20Demo-recallbridge--ai.vercel.app-00dfa2.svg?logo=vercel&logoColor=white)](https://recallbridge-ai.vercel.app)
[![YouTube Video](https://img.shields.io/badge/YouTube-Watch%20Walkthrough-FF0000.svg?logo=youtube&logoColor=white)](https://youtu.be/LYNqUcpnzRc)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI%200.162-009688.svg?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![Next.js](https://img.shields.io/badge/Frontend-Next.js%2016.4-black.svg?logo=next.js&logoColor=white)](https://nextjs.org)
[![MongoDB Atlas](https://img.shields.io/badge/Database-MongoDB%20Atlas%20Vector%20Search-47A248.svg?logo=mongodb&logoColor=white)](https://www.mongodb.com/products/platform/atlas-vector-search)
[![Gemini AI](https://img.shields.io/badge/AI-Google%20Gemini%203.5%20Live-4285F4.svg?logo=google&logoColor=white)](https://ai.google.dev/)
[![TypeScript](https://img.shields.io/badge/Language-TypeScript-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Python](https://img.shields.io/badge/Language-Python%203.12-3776AB.svg?logo=python&logoColor=white)](https://python.org)

> **A Consent-First, Evidence-Backed Personal Memory Assistant with On-Device Face Recognition, Real-Time Gemini Live Audio Streaming, and MongoDB Atlas Vector Search.**

Built as a flagship, production-grade application for cognitive memory support (e.g. individuals with mild cognitive impairment, Alzheimer's, or memory deficits) and loved ones/caregivers.

🌐 **Live Web Application:** [https://recallbridge-ai.vercel.app](https://recallbridge-ai.vercel.app)  
📺 **Full Video Walkthrough & Technical Deep Dive:** [https://youtu.be/LYNqUcpnzRc](https://youtu.be/LYNqUcpnzRc)  
⚡ **Production Backend API:** [https://recallbridge-api.onrender.com](https://recallbridge-api.onrender.com)

---

## 📺 Project Walkthrough & Video Demo

Watch the comprehensive project walkthrough explaining the real-world healthcare motivation, wearable smart-glasses vision, complete feature demonstration, and privacy architecture:

[![RecallBridge AI YouTube Walkthrough](https://img.shields.io/badge/YouTube-Watch%20Full%20Project%20Demo%20%26%20Technical%20Explanation-red?style=for-the-badge&logo=youtube)](https://youtu.be/LYNqUcpnzRc)

👉 **Direct Link:** [https://youtu.be/LYNqUcpnzRc](https://youtu.be/LYNqUcpnzRc)

---

## 📸 Product Screenshots & Visual Tour

### 1. 🏠 Personal Memory Space & System Telemetry
The executive dashboard gives the user instant visibility into enrolled contacts, verified memories, review queue items, and real-time backend telemetry (Gemini Live Voice status, client-side face recognition sandbox, and Atlas HNSW vector index).
![Personal Memory Space Dashboard](docs/screenshots/home-dashboard.jpg)

### 2. 👁️ Multimodal Live Assistant (Client-Side Face Recognition & Gemini Live Voice)
Simulating a smart-glasses companion: face detection runs 100% locally in the browser with WebAssembly and WebGL (`@vladmandic/face-api`). When recognized, the assistant retrieves verified memory context in real time while streaming consent-gated audio to Google Gemini Live.
![Multimodal Live Assistant](docs/screenshots/live-assistant.jpg)

### 3. 👥 People Directory & Biometric Management
A privacy-first directory of trusted contacts with relationship details, language preferences, and one-click camera face enrollment that extracts an anonymous 128-dimensional descriptor without ever storing raw photos.
![People Directory](docs/screenshots/people-directory.png)

---

## 🌟 Key Architecture & Highlights

```
                          ┌───────────────────────────────────────────────┐
                          │               Browser (Client)                │
                          │   Next.js 16 (React 19) + Vladmandic Face-API │
                          └───────┬──────────────────────────────┬────────┘
                                  │                              │
                    1. On-Device Face Embedding    2. 16kHz PCM Audio Stream
                    (128-d vectors only;            (with exponential backoff
                     raw photos NEVER sent)          & in-memory chunk buffer)
                                  │                              │
                                  ▼                              ▼
                          ┌───────────────────────────────────────────────┐
                          │             FastAPI Backend Relay             │
                          │        Bearer JWT + Google OAuth2 / OIDC      │
                          └───────┬──────────────────────────────┬────────┘
                                  │                              │
                 3. Semantic Retrieval (768-d)     4. Live Transcription Relay
                                  │                              │
                                  ▼                              ▼
             ┌──────────────────────────────┐        ┌──────────────────────────────┐
             │     MongoDB Atlas Vector     │        │    Google Gemini 3.5 Live    │
             │   Cosine Similarity Search   │        │     WebSocket Live Stream    │
             └──────────────────────────────┘        └──────────────────────────────┘
```

### 1. 🛡️ Strict Consent & Privacy-First Biometrics
- **Zero Raw Photos in Cloud:** Facial descriptors (128-dimensional mathematical embeddings) are computed **strictly on-device** in the user's browser using `@vladmandic/face-api`. Raw images are never saved to disk or transmitted across the wire.
- **Explicit Consent Gates:** People profiles and session audio require verified, user-affirmed consent before recording or indexing can commence.
- **Complete Deletion Cascade:** Deleting a person or memory purges all associated biometric templates, supersession pointers, and transcript references.

### 2. 🔍 Real-Time Semantic Vector Search (MongoDB Atlas + Gemini)
- Dynamic 768-dimensional text embeddings generated using `gemini-embedding-001`.
- Indexed in MongoDB Atlas via the **`approved_memory_vector`** vector search index with cosine similarity.
- **Hybrid Semantic Fallback:** Automatically switches to token keyword fallback if offline or in local demo mode.
- *Example:* A natural search for `"warm drink"` semantically retrieves `"Priya likes her masala chai with extra ginger"` with **90.9% cosine similarity**—with zero exact keyword overlap.

### 3. 🎙️ Resilient Real-Time Gemini Live Streaming
- Direct bidirectional audio streaming over WebSockets with Google's `gemini-3.5-transcribe-live`.
- **Fault-Tolerant Audio Buffer:** During brief network drops or Wi-Fi handoffs, up to 30 seconds of PCM audio chunks are queued in client memory without dropping words.
- **Exponential Backoff:** Automatic heartbeat ping/pong (every 10s) and exponential reconnection ($1.0\text{s} \to 1.5\text{s} \to 2.25\text{s} \to 3.37\text{s} \to 5.0\text{s}$).

### 4. 👥 True Multi-User Authentication & Caregiver RBAC
- **Google OAuth 2.0 / OIDC:** Cryptographic signature verification via `google-auth` and `pyjwt` with 72-hour signed Bearer JWTs.
- **Multi-Tenant Workspace Isolation:** Every user receives an isolated tenant workspace (`workspace_id`); cross-workspace data access is strictly prevented at the database query layer.
- **Role-Based Access Control (RBAC):**
  - **Primary User (Patient / Owner):** Complete authority over face enrollment, personal data, privacy settings, and memory purge.
  - **Caregiver (Support / Clinical Aide):** Review and approve proposed memories extracted by AI; restricted from modifying patient identity or privacy consents.
- **One-Click Reviewer Passkey:** Instantly switch roles or test without typing passwords.

---

## 🚀 Quick Start (One Command)

### Prerequisites
- **Node.js** 20.9+ (Node 22 or 24 recommended)
- **Python** 3.12+
- Active internet connection (for Google Gemini & MongoDB Atlas)

### Setup & Run

1. **Clone the Repository:**
   ```bash
   git clone https://github.com/abhijeet912/RecallBridge-AI.git
   cd RecallBridge-AI
   ```

2. **Configure Environment:**
   ```bash
   # Copy API environment template
   cp apps/api/.env.example apps/api/.env
   ```
   *Edit `apps/api/.env` to provide your `GEMINI_API_KEY` and optional `MONGODB_URI`.*

3. **Install Dependencies & Seed Demo Data:**
   ```powershell
   # Windows PowerShell
   py -3.12 -m venv apps/api/.venv
   apps/api/.venv/Scripts/python.exe -m pip install -r apps/api/requirements.lock
   npm install
   npm run seed
   ```

4. **Start the Application:**
   ```powershell
   # Launch both FastAPI (Port 8000) and Next.js (Port 3000) simultaneously:
   npm run dev
   ```
   *(Or on Windows, simply double-click or run `.\run.ps1`)*

5. **Open in Browser:**
   - Web App: [http://localhost:3000](http://localhost:3000)
   - API Docs: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
   - Health Status: [http://127.0.0.1:8000/api/health](http://127.0.0.1:8000/api/health)

---

## 📂 Project Structure

```
RecallBridge AI/
├── apps/
│   ├── api/                     # FastAPI Backend Server
│   │   ├── app/
│   │   │   ├── auth.py          # Google OAuth, JWT generation & RBAC dependencies
│   │   │   ├── config.py        # Pydantic environment settings
│   │   │   ├── main.py          # API endpoints, WebSocket relay, Vector search
│   │   │   ├── store.py         # Resilient MongoDB Atlas / local JSON store
│   │   │   └── services/
│   │   │       ├── gemini_service.py           # 768-d Gemini embeddings & extraction
│   │   │       └── memory_conflict_service.py # Contradiction & supersession engine
│   │   └── requirements.lock
│   └── web/                     # Next.js 16 Web Application
│       ├── src/
│       │   ├── app/
│       │   │   ├── assistant/   # Live Camera + Gemini Audio streaming UI
│       │   │   ├── memories/    # Semantic memory search & approval queue
│       │   │   ├── people/      # Consent-backed people profiles & face enrollment
│       │   │   ├── sessions/    # Past session audit & review
│       │   │   └── settings/    # Privacy, language & data purge controls
│       │   ├── components/
│       │   │   ├── AuthModal.tsx    # Google Sign-In & Role Selection Modal
│       │   │   ├── AuthProvider.tsx # Context provider for auth & OIDC
│       │   │   ├── AudioWaveform.tsx# Live SVG audio level visualizer
│       │   │   └── Shell.tsx        # Responsive navigation shell & role badge
│       │   └── lib/
│       │       ├── api.ts           # Type-safe API client with Bearer auth
│       │       └── faceRecognition.ts # Vladmandic Face-API client pipeline
├── scripts/
│   ├── seed_demo_data.py        # Vectorized demo seed script (Priya profile)
│   └── check_env.py             # System verification checklist
├── run.ps1                      # Unified one-click launch script
└── package.json                 # Monorepo configuration (concurrently)
```

---

## 🛠️ Tech Stack & Libraries

| Domain | Technology | Description |
| :--- | :--- | :--- |
| **Frontend** | Next.js 16 (Turbopack) | Modern React 19 architecture with App Router |
| **Styling** | Tailwind CSS v4 | Clean dark/light theme support with CSS variables |
| **Biometrics** | `@vladmandic/face-api` | Client-side TensorFlow.js neural nets (SSD Mobilenet v1) |
| **Audio Processing** | Web Audio API | 16kHz PCM downsampler + ScriptProcessor pipeline |
| **Backend** | FastAPI + Uvicorn | Async Python 3.12 with type-safe Pydantic schemas |
| **Database** | MongoDB Atlas | Cloud document store with replica set clustering |
| **Vector Engine** | Atlas Vector Search | High-dimensional approximate nearest neighbors (HNSW cosine) |
| **AI Models** | Google Gemini 3.5 | `gemini-3.5-transcribe-live`, `gemini-3.5-flash`, `gemini-embedding-001` |
| **Authentication** | Google Identity Services | OpenID Connect, Google OAuth 2.0, PyJWT, HS256 tokens |

---

## 🔒 Compliance & Privacy Declarations

- **Non-Clinical Product:** RecallBridge AI is an assistive technology prototype designed for personal memory scaffolding. It is not an FDA-approved medical device.
- **Biometric Minimization:** Facial embeddings are mathematically non-invertible and generated strictly in browser memory.
- **Right to be Forgotten:** Full GDPR-compliant data purge endpoints (`DELETE /api/privacy/memories`, `DELETE /api/people/{id}`).

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
