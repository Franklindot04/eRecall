"""Routes for the local profile: the display name and the initials shown for it."""

from fastapi import APIRouter, HTTPException, status

from app.db.local_user import find_local_user
from app.db.models import User
from app.dependencies import SessionDep, SettingsDep
from app.schemas import ProfileRead, ProfileUpdate

router = APIRouter(prefix="/profile", tags=["profile"])


def name_or_none(user: User, placeholder: str) -> str | None:
    """The user's display name, or None while it is still the placeholder.

    The first migration names the local user with the placeholder in
    ERECALL_LOCAL_USER_NAME, which means that no name has been set yet.
    """
    name = user.display_name.strip()
    return None if not name or name == placeholder else name


def initials(name: str | None) -> str | None:
    """Up to two capital letters: the first letters of the first and last words."""
    if name is None:
        return None
    words = [word for word in name.split() if word[0].isalnum()]
    if not words:
        return None
    letters = words[0][0] + (words[-1][0] if len(words) > 1 else "")
    return letters.upper()


def _read(user: User, placeholder: str) -> ProfileRead:
    name = name_or_none(user, placeholder)
    return ProfileRead(display_name=name, initials=initials(name))


async def _local_user(session: SessionDep) -> User:
    user = await find_local_user(session)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The local user was not found. Run the database migrations.",
        )
    return user


@router.get("", response_model=ProfileRead)
async def get_profile(session: SessionDep, settings: SettingsDep) -> ProfileRead:
    """Return the local user's display name and initials, both null when no name is set."""
    return _read(await _local_user(session), settings.local_user_name)


@router.patch("", response_model=ProfileRead)
async def update_profile(
    body: ProfileUpdate, session: SessionDep, settings: SettingsDep
) -> ProfileRead:
    """Change the local user's display name. It is trimmed and must be 1 to 60 characters."""
    user = await _local_user(session)
    user.display_name = body.display_name
    await session.commit()
    return _read(user, settings.local_user_name)
