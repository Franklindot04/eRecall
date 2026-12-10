# Frontend

This folder holds the eRecall client application, built with Next.js, TypeScript and Tailwind CSS.

The home page is the chat. A side list shows the conversations and a "New conversation" button. The main area shows the selected conversation's messages and a message box with a Send button. While a reply is on its way the page shows a sending state, and if the reply fails it shows the backend's error text. The header shows whether the backend answers on `/health`.

"New conversation" opens a draft that lives only in the page. It is saved, and shows up in the list, when its first message is sent, so clicking the button again never adds empty conversations.

Replies are rendered as Markdown with GitHub-style tables and lists, using react-markdown and remark-gfm. Raw HTML in a reply is not rendered, links open in a new tab, and your own messages stay plain text.

## What is here

1. `src/app/`: the App Router layout, home page and global styles.
2. `src/components/chat.tsx`: the conversation list, the draft, messages and message box.
3. `src/components/message-markdown.tsx`: renders a reply as Markdown.
4. `src/components/backend-status.tsx`: shows `Backend: ok` or `Backend: unreachable`.
5. `src/lib/api.ts`: the one module that calls the backend. Every request goes through it.
6. `src/lib/config.ts`: reads `NEXT_PUBLIC_API_URL`.
7. `package.json` and `package-lock.json`: dependencies and scripts.
8. `.nvmrc`: the Node.js major version, 26.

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
