"""Routes for stored memories."""

import uuid

from fastapi import APIRouter
from sqlalchemy import select

from app.db.models import Memory, MemoryStatus, Message
from app.dependencies import LocalUserDep, SessionDep
from app.schemas import MemoryRead

router = APIRouter(prefix="/memories", tags=["memories"])


@router.get("", response_model=list[MemoryRead])
async def list_memories(
    session: SessionDep, user_id: LocalUserDep, conversation_id: uuid.UUID | None = None
) -> list[MemoryRead]:
    """List the local user's active memories, newest first.

    Pass conversation_id to see only the memories that came from one conversation.
    """
    query = (
        select(Memory, Message.conversation_id)
        .join(Message, Memory.source_message_id == Message.id)
        .where(Memory.user_id == user_id, Memory.status == MemoryStatus.ACTIVE.value)
        .order_by(Memory.created_at.desc())
    )
    if conversation_id is not None:
        query = query.where(Message.conversation_id == conversation_id)

    rows = await session.execute(query)
    return [
        MemoryRead(
            id=memory.id,
            type=memory.type,
            content=memory.content,
            confidence=memory.confidence,
            status=memory.status,
            created_at=memory.created_at,
            source_message_id=memory.source_message_id,
            conversation_id=source_conversation_id,
        )
        for memory, source_conversation_id in rows
    ]
