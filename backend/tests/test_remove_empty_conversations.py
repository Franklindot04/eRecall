from fastapi import FastAPI
from sqlalchemy import func, select, update

from app.db.models import Conversation, Message, User
from app.maintenance.remove_empty_conversations import remove_empty_conversations
from tests.helpers import local_user_id


async def _add_conversations(app: FastAPI) -> tuple[list[Conversation], list[Conversation]]:
    """Store two empty conversations and two with messages."""
    user_id = await local_user_id(app)
    async with app.state.session_factory() as session:
        empty = [Conversation(user_id=user_id) for _ in range(2)]
        used = [Conversation(user_id=user_id, title=f"Chat {n}") for n in range(1, 3)]
        messages = [Message(conversation=c, role="user", content="Hello") for c in used]
        session.add_all([*empty, *used, *messages])
        await session.commit()
        return empty, used


async def _conversation_ids(app: FastAPI) -> set[object]:
    async with app.state.session_factory() as session:
        return set(await session.scalars(select(Conversation.id)))


async def _message_count(app: FastAPI) -> int:
    async with app.state.session_factory() as session:
        count: int = await session.scalar(select(func.count()).select_from(Message))
        return count


async def test_removes_only_empty_conversations(app: FastAPI) -> None:
    empty, used = await _add_conversations(app)

    removed = await remove_empty_conversations(app.state.session_factory)

    assert removed == len(empty)
    assert await _conversation_ids(app) == {c.id for c in used}
    assert await _message_count(app) == 2


async def test_dry_run_changes_nothing(app: FastAPI) -> None:
    empty, used = await _add_conversations(app)
    before = await _conversation_ids(app)

    counted = await remove_empty_conversations(app.state.session_factory, dry_run=True)

    assert counted == len(empty)
    assert await _conversation_ids(app) == before
    assert await _message_count(app) == 2


async def test_a_renamed_local_user_is_still_found(app: FastAPI) -> None:
    empty, used = await _add_conversations(app)
    user_id = await local_user_id(app)
    async with app.state.session_factory() as session:
        user = await session.get(User, user_id)
        assert user is not None
        original = user.display_name
        user.display_name = "Sam"
        await session.commit()
    try:
        removed = await remove_empty_conversations(app.state.session_factory)
    finally:
        async with app.state.session_factory() as session:
            await session.execute(
                update(User).where(User.id == user_id).values(display_name=original)
            )
            await session.commit()

    assert removed == len(empty)
    assert await _conversation_ids(app) == {c.id for c in used}
