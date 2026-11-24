from datetime import datetime, timezone, timedelta
from typing import Any
import jwt
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests
from fastapi import Header, HTTPException, status
from app.config import get_settings
from app import store

settings = get_settings()


def create_access_token(data: dict[str, Any], expires_delta: timedelta | None = None) -> str:
    """Create a signed JWT token."""
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    if expires_delta:
        expire = now + expires_delta
    else:
        expire = now + timedelta(hours=settings.jwt_expiration_hours)
    to_encode.update({"exp": expire, "iat": now})
    return jwt.encode(to_encode, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict[str, Any] | None:
    """Decode and verify a signed JWT token."""
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
        return payload
    except Exception:
        return None


def verify_google_id_token(token_str: str) -> dict[str, Any]:
    """Verify a Google ID token from Google Identity Services."""
    try:
        id_info = id_token.verify_oauth2_token(
            token_str,
            google_requests.Request(),
            settings.google_client_id
        )
        return id_info
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Google ID token verification failed: {exc}",
        )


async def get_or_create_user(
    email: str,
    name: str,
    avatar_url: str = "",
    role: str = "primary_user",
    workspace_id: str | None = None
) -> dict[str, Any]:
    """Look up a user by email, or create a new user profile with workspace isolation."""
    users = await store.all_docs("users")
    user = next((u for u in users if u.get("email") == email), None)

    if user:
        # Update metadata if needed
        updated = False
        if avatar_url and user.get("avatar_url") != avatar_url:
            user["avatar_url"] = avatar_url
            updated = True
        if name and user.get("name") != name:
            user["name"] = name
            updated = True
        if updated:
            await store.save_doc("users", user)
        return user

    # Create new user
    import uuid
    user_id = f"user_{uuid.uuid4().hex[:12]}"
    user_workspace_id = workspace_id or f"ws_{uuid.uuid4().hex[:12]}"
    
    new_user = {
        "id": user_id,
        "email": email,
        "name": name,
        "avatar_url": avatar_url,
        "role": role,  # 'primary_user' or 'caregiver'
        "workspace_id": user_workspace_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat()
    }
    await store.save_doc("users", new_user)
    return new_user


async def get_current_user(
    authorization: str | None = Header(default=None)
) -> dict[str, Any]:
    """
    FastAPI dependency to extract and validate the authenticated user from the Authorization header.
    Strictly enforces authentication to prevent data leaks across sessions or unauthenticated users.
    """
    if not authorization:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in to access your memory space.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    parts = authorization.split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication header format. Expected 'Bearer <token>'.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = parts[1]
    payload = decode_access_token(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired or is invalid. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Fetch fresh user doc from DB
    user_id = payload.get("sub")
    if user_id:
        doc = await store.get_doc("users", user_id)
        if doc:
            return doc

    return {
        "id": payload.get("sub", "unknown_user"),
        "email": payload.get("email", ""),
        "name": payload.get("name", "User"),
        "avatar_url": payload.get("avatar_url", ""),
        "role": payload.get("role", "primary_user"),
        "workspace_id": payload.get("workspace_id", "local-dev")
    }


def require_role(allowed_roles: list[str]):
    """Role-based access control dependency check."""
    async def role_checker(
        authorization: str | None = Header(default=None)
    ):
        user = await get_current_user(authorization)
        user_role = user.get("role", "primary_user")
        if user_role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied. Requires one of roles: {allowed_roles}. Current role: {user_role}"
            )
        return user
    return role_checker
