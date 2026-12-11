"""Fixed system messages sent to the chat provider. None of them is ever stored."""

from app.names import clean_display_name
from app.providers import ChatMessage

DRAFT_INSTRUCTION = """\
Decide from what the user asked whether part of your reply is meant to be taken and \
used somewhere else: for example an email, message, post, letter, cover letter, story \
or poem they asked you to write, a README, a script for a talk or video, or a document.

Put only that part in a fenced block. Open it with four backticks followed by "draft" \
for plain text, or "draft markdown" for Markdown such as a README, and close it with \
four backticks, so code fences inside it stay intact. Keep any short lead-in or \
follow-up outside the block. For example:

Here is your email:

````draft
Hi Sam,

Thanks for your help today.
````

Answers to questions, facts, explanations, advice and small talk are never drafts, \
however long they are. If it is unclear, do not use a draft block. Put code in normal \
fenced code blocks with a language. If the user asks for no copy button, or says they do \
not want their text in a copy box, write the text as normal Markdown without a draft block."""


def name_line(display_name: str) -> str:
    """One short line that tells the provider the user's name.

    The name is cleaned first, so it can never add a line of its own.
    """
    return f"The user's name is {clean_display_name(display_name)}."


def draft_system_message(display_name: str | None = None) -> ChatMessage:
    """The instruction sent first on every chat request.

    It holds the guidance about draft blocks and, only when the user has set a
    name, one line with that name at the end.
    """
    content = DRAFT_INSTRUCTION
    if display_name and clean_display_name(display_name):
        content += "\n\n" + name_line(display_name)
    return ChatMessage(role="system", content=content)
