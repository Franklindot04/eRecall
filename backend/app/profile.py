"""Routes for the current user's profile: the display name, its initials, the email
and whether the user is a guest."""

from fastapi import APIRouter

from app.db.models import User
from app.dependencies import CurrentUserDep, SessionDep, SettingsDep
from app.schemas import ProfileRead, ProfileUpdate

router = APIRouter(prefix="/profile", tags=["profile"])


def name_or_none(user: User, placeholder: str) -> str | None:
    """The user's display name, or None while it is still the placeholder.

    The first migration names the local user with the placeholder in
    ERECALL_LOCAL_USER_NAME, which means that no name has been set yet. Accounts
    and guests start with an empty name, which means the same.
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
    return ProfileRead(
        display_name=name,
        initials=initials(name),
        email=None if user.is_guest else user.email,
        is_guest=user.is_guest,
    )


@router.get("", response_model=ProfileRead)
async def get_profile(user: CurrentUserDep, settings: SettingsDep) -> ProfileRead:
    """Return the current user's name and initials (both null when no name is set),
    email and whether the user is a guest."""
    return _read(user, settings.local_user_name)


@router.patch("", response_model=ProfileRead)
async def update_profile(
    body: ProfileUpdate, user: CurrentUserDep, session: SessionDep, settings: SettingsDep
) -> ProfileRead:
    """Change the current user's display name. It is cleaned, trimmed and must be 1 to
    60 characters."""
    user.display_name = body.display_name
    await session.commit()
    return _read(user, settings.local_user_name)
