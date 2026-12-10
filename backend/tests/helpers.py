"""Helpers that put rows in the test database for the memory tests."""

import uuid
from collections.abc import Sequence

from fastapi import FastAPI
from sqlalchemy import select

from app.db.models import Conversation, Memory, Message, User
from app.vectors import EMBEDDING_DIMENSIONS


async def local_user_id(app: FastAPI) -> uuid.UUID:
    async with app.state.session_factory() as session:
        user_id: uuid.UUID = await session.scalar(
            select(User.id).order_by(User.created_at).limit(1)
        )
        return user_id


async def add_memories(
    app: FastAPI, user_id: uuid.UUID, contents: Sequence[str]
) -> tuple[uuid.UUID, list[Memory]]:
    """Store one conversation with one user message and a memory per content.

    Returns the conversation id and the memories, in the order given.
    """
    async with app.state.session_factory() as session:
        conversation = Conversation(user_id=user_id)
        message = Message(conversation=conversation, role="user", content="source")
        memories = [
            Memory(
                user_id=user_id,
                source_message=message,
                type="fact",
                content=content,
                confidence=0.9,
            )
            for content in contents
        ]
        session.add_all([conversation, message, *memories])
        await session.commit()
        return conversation.id, memories


def axis(index: int) -> list[float]:
    """A unit vector along one axis."""
    vector = [0.0] * EMBEDDING_DIMENSIONS
    vector[index] = 1.0
    return vector


def between(index_a: int, index_b: int, weight_a: float) -> list[float]:
    """A unit vector in the plane of two axes, with cosine weight_a to the first."""
    vector = [0.0] * EMBEDDING_DIMENSIONS
    vector[index_a] = weight_a
    vector[index_b] = (1 - weight_a**2) ** 0.5
    return vector
