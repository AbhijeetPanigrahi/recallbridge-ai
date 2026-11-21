from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
API_ENV = ROOT / "apps" / "api" / ".env"

if not API_ENV.exists():
    print("Missing apps/api/.env. Copy apps/api/.env.example to apps/api/.env and review its settings.")
    sys.exit(1)

values = {}
for line in API_ENV.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.lstrip().startswith("#"):
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip()

demo = values.get("DEMO_MODE", "false").lower() == "true"
uri = bool(values.get("MONGODB_URI"))
if not demo and not uri:
    print("Set MONGODB_URI or explicitly enable DEMO_MODE=true for a local development workspace.")
    sys.exit(1)
if values.get("APP_ENV", "development").lower() == "production":
    print("Production mode is disabled until authentication and workspace authorization are implemented.")
    sys.exit(1)

print("Environment checklist:")
print(f"- Workspace storage: {'MongoDB configured' if uri else 'local development JSON (DEMO_MODE)'}")
print(f"- Gemini API key: {'configured' if values.get('GEMINI_API_KEY') else 'missing; live captions and AI features unavailable'}")
print("- No secret values were printed.")
