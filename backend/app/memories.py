"""Routes for stored memories: list, change, delete and export."""

import logging
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Conversation, Memory, Message
from app.dependencies import (
    CurrentUserIdDep,
    EmbedderDep,
    SessionDep,
    VectorStoreDep,
    require_account,
)
from app.memory import index_memories
from app.schemas import MemoryExport, MemoryExportItem, MemoryRead, MemoryUpdate
from app.vectors import VectorStore

logger = logging.getLogger(__name__)

# Guests get 403 on every memories route: memories need an account.
router = APIRouter(
    prefix="/memories",
    tags=["memories"],
    dependencies=[Depends(require_account)],
    responses={403: {"description": "Guests have no memories."}},
)

EXPORT_FILE_NAME = "erecall-memories.json"
USER_EDIT_CONFIDENCE = 1.0

StatusFilter = Literal["active", "archived", "all"]


def _read(memory: Memory, conversation_id: uuid.UUID, title: str | None) -> MemoryRead:
    return MemoryRead(
        id=memory.id,
        type=memory.type,
        content=memory.content,
        confidence=memory.confidence,
        status=memory.status,
        edited=memory.edited,
        applies_to_every_reply=memory.applies_to_every_reply,
        created_at=memory.created_at,
        updated_at=memory.updated_at,
        source_message_id=memory.source_message_id,
        conversation_id=conversation_id,
        conversation_title=title,
    )


async def _load(session: AsyncSession, memory_id: uuid.UUID, user_id: uuid.UUID) -> Memory:
    memory = await session.scalar(
        select(Memory).where(Memory.id == memory_id, Memory.user_id == user_id)
    )
    if memory is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Memory not found.")
    return memory


async def _read_one(session: AsyncSession, memory: Memory) -> MemoryRead:
    row = (
        await session.execute(
            select(Message.conversation_id, Conversation.title)
            .join(Conversation, Message.conversation_id == Conversation.id)
            .where(Message.id == memory.source_message_id)
        )
    ).one()
    return _read(memory, row.conversation_id, row.title)


@router.get("", response_model=list[MemoryRead])
async def list_memories(
    session: SessionDep,
    user_id: CurrentUserIdDep,
    conversation_id: uuid.UUID | None = None,
    status: StatusFilter = "active",
) -> list[MemoryRead]:
    """List the current user's memories, newest first.

    status is active (the default), archived or all. Pass conversation_id to see
    only the memories that came from one conversation.
    """
    query = (
        select(Memory, Message.conversation_id, Conversation.title)
        .join(Message, Memory.source_message_id == Message.id)
        .join(Conversation, Message.conversation_id == Conversation.id)
        .where(Memory.user_id == user_id)
        .order_by(Memory.created_at.desc(), Memory.id)
    )
    if status != "all":
        query = query.where(Memory.status == status)
    if conversation_id is not None:
        query = query.where(Message.conversation_id == conversation_id)

    rows = await session.execute(query)
    return [_read(memory, source_id, title) for memory, source_id, title in rows]


@router.get(
    "/export",
    response_model=MemoryExport,
    responses={200: {"description": "A JSON file named erecall-memories.json."}},
)
async def export_memories(session: SessionDep, user_id: CurrentUserIdDep) -> Response:
    """Download every memory of the current user, active and archived, as a JSON file.

    Each memory carries its source message text and conversation. Vectors are
    never included.
    """
    rows = await session.execute(
        select(Memory, Message.content, Message.conversation_id, Conversation.title)
        .join(Message, Memory.source_message_id == Message.id)
        .join(Conversation, Message.conversation_id == Conversation.id)
        .where(Memory.user_id == user_id)
        .order_by(Memory.created_at.desc(), Memory.id)
    )
    export = MemoryExport(
        memories=[
            MemoryExportItem(
                id=memory.id,
                type=memory.type,
                content=memory.content,
                confidence=memory.confidence,
                status=memory.status,
                edited=memory.edited,
                applies_to_every_reply=memory.applies_to_every_reply,
                created_at=memory.created_at,
                updated_at=memory.updated_at,
                source_message_id=memory.source_message_id,
                source_message_text=source_text,
                conversation_id=source_id,
                conversation_title=title,
            )
            for memory, source_text, source_id, title in rows
        ]
    )
    return Response(
        content=export.model_dump_json(indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{EXPORT_FILE_NAME}"'},
    )


@router.patch(
    "/{memory_id}",
    response_model=MemoryRead,
    responses={404: {"description": "Memory not found."}},
)
async def update_memory(
    memory_id: uuid.UUID,
    body: MemoryUpdate,
    session: SessionDep,
    user_id: CurrentUserIdDep,
    embedder: EmbedderDep,
    vector_store: VectorStoreDep,
) -> MemoryRead:
    """Change a memory's content, type, status or applies_to_every_reply.

    A change to content or type is an edit by the user: it sets edited to true
    and confidence to 1.0. New content is embedded again and its vector upserted;
    if that fails, the old vector is removed so it cannot match the old text,
    and the reindex command can fill it in later. A status change is copied to
    the vector store. Turning applies_to_every_reply on or off is a choice
    about when the memory is used, not an edit of what it says, so it leaves
    edited and confidence as they are.
    """
    memory = await _load(session, memory_id, user_id)
    content_changed = body.content is not None and body.content != memory.content
    type_changed = body.type is not None and body.type != memory.type
    status_changed = body.status is not None and body.status != memory.status

    if body.content is not None:
        memory.content = body.content
    if body.type is not None:
        memory.type = body.type
    if body.status is not None:
        memory.status = body.status
    if body.applies_to_every_reply is not None:
        memory.applies_to_every_reply = body.applies_to_every_reply
    if content_changed or type_changed:
        memory.edited = True
        memory.confidence = USER_EDIT_CONFIDENCE
    await session.commit()

    if content_changed and await index_memories([memory], embedder, vector_store) == 0:
        await _remove_vector(vector_store, memory.id)
    elif status_changed:
        try:
            await vector_store.set_status(memory.id, memory.status)
        except Exception as error:
            logger.warning(
                "Updating the vector status failed for memory %s (%s)",
                memory.id,
                type(error).__name__,
            )

    return await _read_one(session, memory)


async def _remove_vector(vector_store: VectorStore, memory_id: uuid.UUID) -> None:
    try:
        await vector_store.delete(memory_id)
    except Exception as error:
        logger.warning(
            "Removing the vector failed for memory %s (%s)", memory_id, type(error).__name__
        )


@router.delete(
    "/{memory_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={404: {"description": "Memory not found."}},
)
async def delete_memory(
    memory_id: uuid.UUID,
    session: SessionDep,
    user_id: CurrentUserIdDep,
    vector_store: VectorStoreDep,
) -> Response:
    """Delete a memory and remove its vector from the vector store."""
    memory = await _load(session, memory_id, user_id)
    await _remove_vector(vector_store, memory.id)
    await session.delete(memory)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
