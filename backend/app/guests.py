"""Starting a guest session, for chatting without an account."""

from fastapi import APIRouter, status

from app.accounts import create_guest, guest_expiry
from app.dependencies import SessionDep, SettingsDep
from app.schemas import GuestSession

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/guest", status_code=status.HTTP_201_CREATED, response_model=GuestSession)
async def start_guest_session(session: SessionDep, settings: SettingsDep) -> GuestSession:
    """Create a guest and return its token. The token is shown only this once.

    Send it as "Authorization: Guest <token>". Guests can chat, but get no
    memories, and can send ERECALL_GUEST_DAILY_MESSAGES messages in any 24 hours.
    The guest and its conversations are removed after ERECALL_GUEST_RETENTION_HOURS.
    """
    user, token = await create_guest(session)
    return GuestSession(
        token=token,
        expires_at=guest_expiry(user, settings),
        daily_messages=settings.guest_daily_messages,
    )
