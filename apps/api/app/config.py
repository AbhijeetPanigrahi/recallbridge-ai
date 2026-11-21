from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: str = "development"
    api_host: str = "127.0.0.1"
    api_port: int = 8000
    web_origin: str = "http://localhost:3000"
    secret_key: str = ""
    demo_mode: bool = False
    log_level: str = "INFO"
    google_client_id: str = "993021030053-o81g8l26qak4fu4sqkbdemvmtqr357tq.apps.googleusercontent.com"
    jwt_secret: str = "recallbridge-super-secret-jwt-key-2026-production"
    jwt_algorithm: str = "HS256"
    jwt_expiration_hours: int = 72
    mongodb_uri: str = ""
    mongodb_database: str = "recallbridge"
    gemini_api_key: str = ""
    gemini_live_transcription_model: str = "gemini-3.5-transcribe-live"
    gemini_text_model: str = "gemini-3.5-flash"
    gemini_embedding_model: str = "gemini-embedding-001"
    embedding_dimensions: int = 768
    face_match_threshold: float = 0.50
    face_ambiguity_margin: float = 0.05
    face_stable_match_frames: int = 3
    face_match_cooldown_ms: int = 5000
    live_session_max_minutes: int = 9
    max_audio_upload_mb: int = 12
    max_transcript_chars_per_session: int = 100000

    model_config = SettingsConfigDict(env_file=(".env", "../../.env"), extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()
