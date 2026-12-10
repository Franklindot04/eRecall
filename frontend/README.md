# Frontend

This folder holds the eRecall client application, built with Next.js, TypeScript and Tailwind CSS.

## Layout

Every page has the same frame: a sidebar on the left, a header at the top, and the page below the header.

1. The sidebar shows the eRecall mark and name, a "New conversation" button, a search box that filters conversation titles, and the conversations grouped as Today, Yesterday, Previous 7 days and Older by their last message. The open conversation is marked with the accent colour.
2. Each conversation has a small menu, opened with its "..." button, that holds Delete. Delete asks for confirmation in place, with a second "Delete" and a "Cancel", and says that the memories from that conversation are deleted too. Deleting the open conversation returns to a draft.
3. On wide screens the sidebar can be collapsed with the button next to the name, and opened again from the header.
4. Below 768 px the sidebar is a drawer. The menu button in the header opens it and moves focus into it. Escape, a click outside it, or choosing a conversation closes it, and focus goes back to the menu button. While it is open, Tab stays inside it and the rest of the page cannot be reached.
5. The header has the Chat and Memories links, a small dot for the backend status (green when `/health` answers, red when it does not, with the text read out to screen readers), and the theme switch.

## Themes

The theme switch offers System, Light and Dark. The choice is saved in browser storage under `erecall-theme`; when storage is blocked it still applies to the open page. A small script in `<head>` applies the saved theme before the first paint, so the page never flashes the wrong theme. With System, the page follows the system setting as it changes.

Colours are CSS variables in `src/app/globals.css`, and both themes set the same names, so components look the same in structure in either theme. The accent colour is defined once, as `--accent`, and every accent shade is mixed from it. It is used for the send button, focus rings, the open conversation, the active tab and the "Every reply" mark. The text colours meet a contrast of at least 4.5:1 against their backgrounds in both themes.

## Chat

1. An empty draft shows a welcome screen: a short line about what eRecall does and four suggested prompts. Clicking a prompt fills the message box.
2. Your messages are on the right in a soft accent bubble. Replies are on the left, without a bubble, next to the eRecall mark, at a comfortable reading width.
3. While a reply is on its way, three dots show that eRecall is thinking. They hold still when the system asks for reduced motion.
4. The message box grows with its text up to a limit, then scrolls. Enter sends, Shift+Enter adds a new line, and the send button is disabled while sending or when the box is empty.
5. A failed reply shows the error with a Retry button. When the backend kept the message and only the reply failed, Retry asks for the reply alone, so the message is stored once. When the backend could not be reached, the message is kept in view and Retry sends it. A conversation that ends with a message without a reply, for example after a reload, shows "This message has no reply yet." with the same Retry.
6. "Used N memories" is a small chip under a reply. It opens a panel that lists each memory sent, with the "Every reply" mark on the ones sent because of the switch, and a link to the Memories page.
7. The view scrolls to the newest message, unless you have scrolled up to read.
8. "New conversation" opens a draft that lives only in the page. It is saved, and shows up in the list, when its first message is sent, so clicking the button again never adds empty conversations. Opening `/?conversation=<id>` shows that conversation, and the address follows the open conversation.

Replies are rendered as Markdown with GitHub-style tables and lists, using react-markdown and remark-gfm. Raw HTML in a reply is not rendered, links open in a new tab, and your own messages stay plain text.

## Memories page

`/memories` lists the stored memories, newest first. Each card shows the type, the "Every reply" mark when it is used in every reply, an "Edited" mark when you changed it, an "Archived" mark, the text, and the conversation it came from as a link back to it in the chat.

1. The tabs Active, Archived and All each show a count. Arrow keys, Home and End move between them.
2. The search box keeps memories whose text holds every word you type. The Fact, Preference, Event and Goal chips keep only the chosen types; with none chosen, every type is shown.
3. Edit changes the text and type in place. Escape or Cancel leaves without saving.
4. Archive and Restore move a memory between active and archived. Archived memories are not used in replies.
5. "Use in every reply" is a switch on each memory. When it is on, the memory is sent with every reply, whatever the message is about, and shows the "Every reply" mark. The backend turns it on by itself for preferences about how you want replies, such as "I prefer short answers". Screen readers hear it as a switch, on or off, with the memory's text.
6. Delete asks for confirmation in place, with a second "Delete" and a "Cancel".
7. Export downloads every memory as `erecall-memories.json`.
8. Empty states explain what to do when there are no memories yet, no archived memories, or no memories that match the search and filters.

## Draft cards and copy buttons

1. A fenced block with the info string `draft` or `draft markdown` is shown as a draft card: a light border, a small "Draft" label, and the content rendered as Markdown. The backend asks the model to use these blocks only for text the user will take and use elsewhere, such as an email or a README.
2. The card's Copy button, labelled "Copy draft" for screen readers, copies the Markdown source for `draft markdown`, and plain text with the Markdown marks removed for `draft`. Both come from the source text in the Markdown tree, not from the page.
3. Any other fenced code block shows its language, when it has one, and a Copy button labelled "Copy code" that copies exactly the code.
4. A Copy button shows "Copied" or "Copy failed" for about two seconds and announces it to screen readers. It appears on hover and keyboard focus, and is always visible on touch screens.
5. Inline code and your own messages never get a button.
6. Draft cards and code blocks always have a Copy button. There is no switch: the model decides which part of a reply is a draft, and leaves it out when the user asks for no copy button.

## Accessibility

1. Every control can be reached and used with the keyboard, and keyboard focus always shows an accent ring.
2. Icon buttons have labels for screen readers. The theme switch is a radio group, the Memories tabs are a tab list, the conversation menu is a menu, and the drawer is a modal dialog.
3. No browser dialogs are used. Changes are announced to screen readers.
4. A "Skip to content" link is the first thing focus reaches on every page.

## What is here

1. `src/app/`: the root layout with the theme script, the chat home page, the Memories page in `memories/`, and the colour variables and global styles in `globals.css`.
2. `src/components/app-shell.tsx`: the page frame, the sidebar's collapsed and drawer states, and where focus goes when they change.
3. `src/components/sidebar.tsx` and `conversation-item.tsx`: the sidebar, its search and groups, and each conversation with its menu and delete confirmation.
4. `src/components/conversations-context.tsx`: the conversation list and the open conversation, shared by the sidebar and the chat.
5. `src/components/site-header.tsx`, `backend-status.tsx` and `theme-switch.tsx`: the header, the status dot and the theme switch.
6. `src/components/chat.tsx`, `welcome.tsx`, `thinking-indicator.tsx` and `memories-used.tsx`: the chat, the welcome screen, the thinking dots and the memories chip with its panel.
7. `src/components/memory-list.tsx` and `memory-card.tsx`: the Memories page with its tabs, search and filters, and each memory card.
8. `src/components/message-markdown.tsx` and `copy-button.tsx`: replies as Markdown, with draft cards, code blocks and their Copy buttons.
9. `src/components/every-reply-mark.tsx`, `logo-mark.tsx`, `icons.tsx` and `ui.ts`: the "Every reply" mark, the eRecall mark, small inline icons, and shared button and field styles.
10. `src/components/use-narrow-screen.ts`: tells whether the screen is narrower than 768 px.
11. `src/lib/api.ts`: the one module that calls the backend. Every request goes through it; components and pages never call `fetch`.
12. `src/lib/conversations.ts`: titles, date grouping, ordering and search for conversations.
13. `src/lib/memory-filters.ts`: tab counts, search and type filters for memories.
14. `src/lib/plain-text.ts`: turns Markdown source into plain text for copying a `draft` card.
15. `src/lib/theme.ts`: reading, saving and applying the theme, and the script that runs before paint.
16. `src/lib/errors.ts` and `config.ts`: error text for failed requests, and `NEXT_PUBLIC_API_URL`.
17. `src/lib/*.test.ts`: unit tests for the helpers, run with Vitest.
18. `package.json`, `package-lock.json` and `vitest.config.mts`: dependencies, scripts and the test set-up.
19. `.nvmrc`: the Node.js major version, 26.

## Requirements

1. Node.js 26. With nvm, run `nvm use` in this folder.
2. npm, which comes with Node.js.

## Run it

```bash
npm ci
npm run dev
```

The app listens on http://127.0.0.1:3000. Start the database and the backend first, so the status dot is green and conversations load.

## Check it

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

`npm run test` runs the unit tests for date grouping, conversation search, memory search and filters, and plain-text copy. CI runs the same commands on every pull request.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:8000` | Base URL of the backend API. |

`NEXT_PUBLIC_` variables are read when the app is built, so rebuild after changing one. Keep local values in `.env.local`, which git ignores.

See [Development workflow](../docs/development.md) for setting up both apps together.
