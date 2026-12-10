# Frontend

This folder holds the eRecall client application, built with Next.js, TypeScript and Tailwind CSS.

The home page is the chat. A side list shows the conversations and a "New conversation" button. The main area shows the selected conversation's messages and a message box with a Send button. While a reply is on its way the page shows a sending state, and if the reply fails it shows the backend's error text. The header has "Chat" and "Memories" links and shows whether the backend answers on `/health`.

"New conversation" opens a draft that lives only in the page. It is saved, and shows up in the list, when its first message is sent, so clicking the button again never adds empty conversations.

Replies are rendered as Markdown with GitHub-style tables and lists, using react-markdown and remark-gfm. Raw HTML in a reply is not rendered, links open in a new tab, and your own messages stay plain text.

Each conversation in the list has a Delete button. It asks for confirmation in place, with a second "Delete" and a "Cancel", and says that the memories from that conversation are deleted too. Deleting the open conversation returns to a draft. Opening `/?conversation=<id>` shows that conversation.

## Memories page

`/memories` lists the stored memories, newest first, with their type, text, an "Edited" mark when you changed one, an "Every reply" mark when it is used in every reply, and the conversation they came from as a link back to it in the chat.

1. Active, Archived and All filter the list.
2. Edit changes the text and type in place. Escape or Cancel leaves without saving.
3. Archive and Restore move a memory between active and archived. Archived memories are not used in replies.
4. Delete asks for confirmation in place, with a second "Delete" and a "Cancel".
5. Export downloads every memory as `erecall-memories.json`.
6. "Use in every reply" is a switch on each memory. When it is on, the memory is sent with every reply, whatever the message is about, and shows the "Every reply" mark. The backend turns it on by itself for preferences about how you want replies, such as "I prefer short answers". Screen readers hear it as a switch, on or off, with the memory's text.

In the chat, "Used N memories" under a reply lists each memory sent, with the "Every reply" mark on the ones sent because of the switch.

No browser dialogs are used. Changes are announced to screen readers, and every control has a clear label.

## Draft cards and copy buttons

1. A fenced block with the info string `draft` or `draft markdown` is shown as a draft card: a light border, a small "Draft" label, and the content rendered as Markdown. The backend asks the model to use these blocks only for text the user will take and use elsewhere, such as an email or a README.
2. The card's Copy button, labelled "Copy draft" for screen readers, copies the Markdown source for `draft markdown`, and plain text with the Markdown marks removed for `draft`. Both come from the source text in the Markdown tree, not from the page.
3. Any other fenced code block shows its language, when it has one, and a Copy button labelled "Copy code" that copies exactly the code.
4. A Copy button shows "Copied" or "Copy failed" for about two seconds and announces it to screen readers. It appears on hover and keyboard focus, and is always visible on touch screens.
5. Inline code and your own messages never get a button.
6. Draft cards and code blocks always have a Copy button. There is no switch: the model decides which part of a reply is a draft, and leaves it out when the user asks for no copy button.

## What is here

1. `src/app/`: the App Router layout, the chat home page, the Memories page in `memories/` and global styles.
2. `src/components/chat.tsx`: the conversation list with delete, the draft, messages and message box.
3. `src/components/memory-list.tsx`: the Memories page list, filters, edit, archive, delete and export.
4. `src/components/every-reply-mark.tsx`: the "Every reply" mark shared by the Memories page and the chat.
5. `src/components/site-header.tsx`: the header with the Chat and Memories links.
5. `src/components/message-markdown.tsx`: renders a reply as Markdown, with draft cards and code blocks.
6. `src/components/copy-button.tsx`: the Copy button used by draft cards and code blocks.
7. `src/components/backend-status.tsx`: shows `Backend: ok` or `Backend: unreachable`.
8. `src/lib/api.ts`: the one module that calls the backend. Every request goes through it.
9. `src/lib/plain-text.ts`: turns Markdown source into plain text for copying a `draft` card.
10. `src/lib/config.ts`: reads `NEXT_PUBLIC_API_URL`.
11. `package.json` and `package-lock.json`: dependencies and scripts.
12. `.nvmrc`: the Node.js major version, 26.

## Requirements

1. Node.js 26. With nvm, run `nvm use` in this folder.
2. npm, which comes with Node.js.

## Run it

```bash
npm ci
npm run dev
```

The app listens on http://127.0.0.1:3000. Start the database and the backend first, so the status line shows `Backend: ok` and conversations load.

## Check it

```bash
npm run lint
npm run typecheck
npm run build
```

CI runs the same commands on every pull request.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:8000` | Base URL of the backend API. |

`NEXT_PUBLIC_` variables are read when the app is built, so rebuild after changing one. Keep local values in `.env.local`, which git ignores.

See [Development workflow](../docs/development.md) for setting up both apps together.
