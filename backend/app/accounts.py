"""Finding the user behind a request: signed-in accounts and guests."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import AuthIdentity
from app.config import Settings
from app.db.local_user import find_local_user
from app.db.models import User

# last_seen_at is written at most this often per user.
LAST_SEEN_GAP = timedelta(minutes=5)
MAX_EMAIL_LENGTH = 320


def hash_guest_token(token: str) -> str:
    """SHA-256 of a guest token, in hex. Only this is stored."""
    return hashlib.sha256(token.encode()).hexdigest()


def new_guest_token() -> str:
    """A random guest token with 256 bits of randomness."""
    return secrets.token_urlsafe(32)


def guest_expiry(user: User, settings: Settings) -> datetime:
    """When a guest's token stops working and the guest can be removed."""
    return user.created_at + timedelta(hours=settings.guest_retention_hours)


def _email(identity: AuthIdentity) -> str | None:
    email = identity.email
    return email if email and len(email) <= MAX_EMAIL_LENGTH else None


def _note_seen(user: User, now: datetime) -> bool:
    if user.last_seen_at is None or now - user.last_seen_at >= LAST_SEEN_GAP:
        user.last_seen_at = now
        return True
    return False


async def _take_over_local_user(session: AsyncSession, identity: AuthIdentity) -> User | None:
    """Give the local user to this account, when it has no account yet.

    The local user is the oldest user. The update only matches while its
    auth_subject is still null, so only one account can ever take it over.
    """
    local = await find_local_user(session)
    if local is None or local.auth_subject is not None or local.is_guest:
        return None
    claimed = await session.scalar(
        update(User)
        .where(User.id == local.id, User.auth_subject.is_(None), User.is_guest.is_(False))
        .values(auth_subject=identity.subject, email=_email(identity))
        .returning(User.id)
    )
    if claimed is None:
        await session.rollback()
        return None
    await session.commit()
    await session.refresh(local)
    return local


async def user_for_identity(
    session: AsyncSession, identity: AuthIdentity, settings: Settings
) -> User:
    """Return the user for a verified account, creating it on its first request.

    With ERECALL_CLAIM_LOCAL_DATA and a confirmed email, the first account takes
    over the local user instead of getting a new row. The stored email follows
    the token's.
    """
    now = datetime.now(UTC)
    user = await session.scalar(select(User).where(User.auth_subject == identity.subject))
    if user is None and settings.claim_local_data and identity.email_confirmed:
        user = await _take_over_local_user(session, identity)
    if user is None:
        user = User(display_name="", auth_subject=identity.subject, email=_email(identity))
        user.last_seen_at = now
        session.add(user)
        try:
            await session.commit()
            return user
        except IntegrityError:
            # Another request for the same new account created it first.
            await session.rollback()
            user = await session.scalar(select(User).where(User.auth_subject == identity.subject))
            if user is None:
                raise
    changed = _note_seen(user, now)
    email = _email(identity)
    if email is not None and user.email != email:
        user.email = email
        changed = True
    if changed:
        await session.commit()
    return user


async def create_guest(session: AsyncSession) -> tuple[User, str]:
    """Create a guest and return it with its token. The token is not kept."""
    token = new_guest_token()
    user = User(
        display_name="",
        is_guest=True,
        guest_token_hash=hash_guest_token(token),
        last_seen_at=datetime.now(UTC),
    )
    session.add(user)
    await session.commit()
    return user, token


async def guest_for_token(session: AsyncSession, token: str, settings: Settings) -> User | None:
    """Return the guest a token belongs to, or None when it is unknown or has expired."""
    now = datetime.now(UTC)
    cutoff = now - timedelta(hours=settings.guest_retention_hours)
    user = await session.scalar(
        select(User).where(
            User.guest_token_hash == hash_guest_token(token),
            User.is_guest.is_(True),
            User.created_at > cutoff,
        )
    )
    if user is not None and _note_seen(user, now):
        await session.commit()
    return user
