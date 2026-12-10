from fastapi import FastAPI
from sqlalchemy import func, select

from app.db.models import Conversation, Message
from app.maintenance.remove_empty_conversations import remove_empty_conversations
from tests.helpers import local_user_id

LOCAL_USER_NAME = "Local user"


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

    removed = await remove_empty_conversations(app.state.session_factory, LOCAL_USER_NAME)

    assert removed == len(empty)
    assert await _conversation_ids(app) == {c.id for c in used}
    assert await _message_count(app) == 2


async def test_dry_run_changes_nothing(app: FastAPI) -> None:
    empty, used = await _add_conversations(app)
    before = await _conversation_ids(app)

    counted = await remove_empty_conversations(
        app.state.session_factory, LOCAL_USER_NAME, dry_run=True
    )

    assert counted == len(empty)
    assert await _conversation_ids(app) == before
    assert await _message_count(app) == 2


async def test_unknown_user_removes_nothing(app: FastAPI) -> None:
    await _add_conversations(app)
    before = await _conversation_ids(app)

    removed = await remove_empty_conversations(app.state.session_factory, "Someone else")

    assert removed == 0
    assert await _conversation_ids(app) == before
