# Frontend

This folder holds the eRecall client application, built with Next.js, TypeScript and Tailwind CSS.

## Layout

The app fills the window at every width, with no outer margin, rounded corners or shadow: the sidebar sits flush on the left, full height, with a thin line on its right, and the main area takes the rest, with a top bar and the page below it. The glow is placed from the main area's own right edge, so it stays in the same place whether the sidebar is open or collapsed. The type is Outfit, loaded with `next/font/google`, so it is downloaded when the app is built and served by the app itself.

1. The sidebar is 280 px wide. From the top it shows the eRecall logo tile and name with a search button and a collapse button, a "New chat" button, the "Features" section with Chat and Memories, the most recent conversations under "Recent", a "View more" button, free space, a thin line, and the account row. The open conversation has a small accent bar.
2. How many recent conversations it lists follows the sidebar's height: the list fills at most about half of the sidebar, lists at most 8, and shows at least 5 when there are that many. While Settings is open from 768 px up, the Features section steps aside and the list may take its room, up to 12 rows, always keeping a gap of at least 16 px between "View more" and the panel; it keeps at least 3 rows, and below that the panel gets shorter instead. In short windows the Features section is left out, so the list and Settings keep their room. On touch screens from 768 px up that are shorter than 960 px, the Features section is left out too, as the top bar already links to both pages.
3. "View more" and the search button open a dialog in the middle of the window with every conversation, grouped as Today, Yesterday, Previous 7 days and Older by their last message, and a search box that keeps the titles holding every word you type. Each row has the same menu and Delete as in the sidebar, and the list scrolls inside the dialog. Down from the search box goes to the first conversation, Up and Down move between them, and Enter opens one, which closes the dialog. Escape first empties the search box, then closes the dialog; focus stays inside it while it is open and goes back to the button that opened it. Below 768 px it is a full-screen sheet.
4. Each conversation has a small menu, opened with its "..." button, that holds Delete. Delete asks for confirmation in place, with a second "Delete" and a "Cancel", and says that the memories from that conversation are deleted too. Deleting the open conversation returns to a draft.
5. The account row at the bottom shows your initials, or a person icon, your name or your email, and your email under it; a guest sees "Guest" with a Sign in button. Pressing it opens Settings just above it, and pressing it again closes Settings. While a signed-in user has not upgraded, an "Upgrade" pill sits at its end; plans are not built yet, so `src/lib/plan.ts` always answers "not upgraded", the pill does nothing, and screen readers hear it as "Upgrade, Soon".
6. From 768 px up the collapse button turns the sidebar into a 64 px icon strip, and the main area takes the room it frees. The strip holds the logo, a button that opens the sidebar again, New chat, search, Memories, and your avatar at the bottom, which opens the sidebar with Settings open. Every strip button has a label for screen readers and a tooltip that shows on hover and on keyboard focus. The choice is saved in browser storage under `erecall-sidebar`; when storage is blocked it still applies to the open page. A small script in `<head>` applies the saved choice before the first paint. Until a choice is saved the sidebar starts as the strip between 768 and 1024 px, so the page has room, and open from 1024 px up. Collapsing moves focus to the strip's open button, and opening moves it to the collapse button.
7. Below 768 px the sidebar is a drawer. The menu button in the top bar opens it and moves focus into it. Escape, a click outside it, or choosing a conversation closes it, and focus goes back to the menu button. While it is open, Tab stays inside it and the rest of the page cannot be reached.
8. The top bar has Home, Memories and Help, a small dot for the backend status (green when `/health` answers, red when it does not, with the text read out to screen readers), the Tips button and the account button, which shows the initials of your name, or a person icon while no name is set. Only the current page's link is underlined; opening a panel never moves or adds the underline. Home opens the home screen, a new conversation.
9. Settings is one panel, described in [Settings](#settings). It opens from the account row, from the avatar on the strip, or from Settings in the account menu; the last two open the sidebar, or the drawer on phones, with the panel already open, so it always appears in the same place. From 768 px up it sits directly above the account row, takes at most a quarter of the sidebar's height and scrolls inside; the main list has no header of its own. It closes with the account row, Escape on the main list or a click outside it, and focus goes back to the account row. Below 768 px it covers the whole screen, with its title, the back button on pages and a close button at the top, inside the screen's safe areas. While the sidebar is collapsed, and on phones, the account button in the top bar opens a small menu with Settings and Local profile. Help opens a small panel under the top bar with a short guide, the keyboard shortcuts and a link to the docs. Escape or the close button closes a panel and returns focus to the button that opened it, and a click outside closes it too.
10. Tips opens a menu of suggested prompts; choosing one fills the message box. The account button opens a small panel about the local profile with your name, which becomes the signed-in user once there are accounts.
11. Below 768 px the top bar keeps the menu button, the logo, the status dot, Tips and the account menu, and Home, Memories and Help move into a "..." menu.
12. An orange glow sits in the top right of the main area and fades out lower down. It is at full strength on the home screen and softer on the Memories page. On phones it keeps its shape at a smaller size.
13. An open conversation with messages sits on a calmer reading surface: close to black in the dark theme and close to ivory in the light theme, with the glow faded to a faint hint. Going back to the home screen brings the full glow back. The change is a short fade, skipped when the system asks for reduced motion. The sidebar and the top bar do not change.
14. The sidebar, the top bar and the home screen show at once on first load, before any data arrives. While the conversation list loads, the sidebar shows placeholder rows the size of real ones. The type uses a fallback font sized to match Outfit, so nothing moves when it arrives.
15. Headings and the home screen scale smoothly with the screen width, and nothing scrolls sideways from 360 px up.

## Themes

Theme, in Settings under General, offers Dark, Light and System. Dark is the default when nothing is saved. The choice is saved in browser storage under `erecall-theme`; when storage is blocked it still applies to the open page. A small script in `<head>` applies the saved theme, or dark, before the first paint, so the page never flashes the wrong theme. With System, the page follows the system setting as it changes.

Every colour is a CSS variable in `src/app/globals.css`. The dark theme is set on `:root` and the light theme on `[data-theme="light"]`, with the same names, so components need no separate style for either theme. The variables cover the app's background, the sidebar and its line, cards and lines, text, the orange accent and logo tiles, the message box, the top bar links and the glow.

1. Dark: a black background, a near-black sidebar, `#0e0e0e`, with a `#1f1f1f` line on its right, near-black cards, white and grey text, and an orange accent. The reading surface is a deeper black, `#020202`. The logo tile is near-black, `#0d0d0d`, with a fine warm line in the orange at 28%, so the orange mark is the brightest thing on it.
2. Light: warm ochre and champagne cream, in the same structure. A cream background, an ivory sidebar with a sand line on its right, ivory cards with sand borders and pills, dark espresso text, ochre for the New chat label and links, golden amber for the sparkle, and a glow in muted peach and golden amber in the same place as in the dark theme. Main buttons and the send button are espresso with ivory text and icons. The reading surface is a lighter ivory, `#fffcf7`. The logo tile is dark espresso, `#2b1d14`, with the same orange mark, `#f4974a`, and a slightly lighter espresso line, `#4a3424`.

The mark has a contrast of 8.7:1 on the dark tile and 7.3:1 on the espresso tile. Every logo tile follows the theme: in the sidebar and its strip, on the home screen, next to replies, in the phone top bar and in the profile panel. The tab icon and the home screen icons always use the dark tile.

The reading surface has its own variables, `--reading-bg` and `--glow-reading` (the glow's strength over it), next to the others. Text on it meets a contrast of at least 12:1 in both themes.

Text colours meet a contrast of at least 4.5:1 against their backgrounds in both themes, including the top bar links over the glow.

## Signing in

Every page but `/sign-in` needs someone signed in, as an account or a guest. With nobody signed in, the app opens `/sign-in?next=<page>` and goes back to that page afterwards. Until the session is read, the frame stays empty, so nothing of another account is shown.

1. `src/lib/auth.ts` wraps the two providers. With `NEXT_PUBLIC_AUTH_PROVIDER=supabase` and the Supabase URL and publishable key set, it uses `@supabase/supabase-js`, which keeps the session in browser storage and refreshes it before it expires. Otherwise it uses the fake provider, for local work: any made-up email and a password of at least 8 characters sign in at once, "Email me a link" and the GitHub and Google buttons sign in at once too, and the token `fake:<subject>:<email>` is kept under `erecall-auth`. The backend must use its fake provider as well.
2. `src/lib/api.ts` adds `Authorization: Bearer <token>`, or `Authorization: Guest <token>`, to every request, streamed replies included. A 401 drops the session and opens the sign-in page, remembering the page.
3. The sign-in page has the logo and a short line, "Continue with GitHub", "Continue with Google" when `NEXT_PUBLIC_AUTH_GOOGLE=true`, email and password with Sign in and Create account, "Email me a link", and "Continue as guest". Errors are shown in plain words, including "Confirm your email first" when Supabase refuses an unconfirmed email, and errors the sign-in service puts in the address after a redirect. On phones it is one column; from 768 px up the logo and line sit to the left of the form. It follows the theme.
4. The account row shows the profile name, or the account's name (such as the GitHub name), or the email, with the email under it, and Upgrade. A guest sees "Guest", "Memories are off" and a Sign in button instead of Upgrade, and the home screen says that memories are off for guests.
5. The greeting uses the first word of the profile name, or of the account's name when no name is set. The account row and the profile panel show the full name.
6. Guests do not see Memories in the sidebar, the icon strip, the top bar or Settings. The Memories page asks them to sign in.
7. Signing in as a different account draws the whole app again, so nothing kept in memory for one account is shown to the next.

## Settings

Every item in the Settings panel is described once, in `src/lib/settings-items.ts`: its label, its kind (a page, a toggle, a link or an action), the items it holds if it is a page, and whether it is available. A page can hold pages of its own. The panel is drawn from that list alone. The main list has one row per page:

1. Profile: Your name, and Email, the account's email (not shown to guests).
2. General: Theme, Accent colour, Language, Intelligence level, Auto-correct spelling and Haptic feedback.
3. Notifications: When a reply is ready, and When a memory changes (not shown to guests).
4. Memory and privacy (not shown to guests): Memory, Custom instructions, Manage memories, which opens the Memories page, Incognito mode, and the Storage page inside it. Storage shows how many conversations and memories you have, Export memories and Delete all conversations. The conversation count opens the dialog with every conversation; the memory count, active and archived, opens the Memories page.
5. Account: the Security and login page (Password, Two-factor authentication, and Active sessions, which signs out on every device), Usage and limits, Credits, the Manage accounts page (Add account), and, set apart under a line, Sign out, or Sign in for a guest. Guests do not see Security and login.
6. Help and legal: Getting started, which opens the docs in a new tab; Contact, which opens your mail app with ajerofranklin_dev@proton.me; Discord, Privacy policy, and Terms and conditions.

From 768 px up the rows of the main list are short single lines. Below 768 px, where the panel covers the whole screen, the rows are taller. On a page, descriptions are shown in full.

Your name, Email, Theme, Auto-correct spelling, Manage memories, the Storage counts, Export memories, Active sessions, Sign out, Sign in, Getting started and Contact work now. Every other item is dimmed with a "Soon" tag and cannot be changed. It can still be reached with the keyboard, and screen readers hear that it is coming soon and not available yet. A page opens only when something on it works; a page whose items are all "Soon", such as Notifications for now, shows the tag on its row and does not open.

A row with ">" opens its page inside the panel. The page slides in, with a back button and its title at the top; with reduced motion it appears without sliding. A page inside a page opens the same way. Back, or Escape, goes up one page with focus on the row that opened the page, and Escape on the main list closes the panel. On phones, Tab stays inside the panel.

Auto-correct spelling turns the browser's spelling check and auto-correct on or off for the message box and the memory editor. It is on by default and saved in browser storage under `erecall-spelling`; when storage is blocked it still applies to the open page.

### Switching an item on

1. Build what the item does. A page needs only its items. A link needs an `href`. A toggle or an action needs a control in `src/components/settings-controls.tsx`, added to `SETTINGS_CONTROLS` under the item's id.
2. Set the item's `available` to true in `src/lib/settings-items.ts`. A page becomes available by itself once one of its items is.
3. Add the id to the list of available items in `src/lib/settings-items.test.ts`.
4. To show an item only to signed-in accounts or only to guests, set its `audience` to `"account"` or `"guest"`. The panel shows each level through `itemsFor`.

Nothing else in the panel changes.

### Your name

"Your name" in Settings is saved with `PATCH /profile` when you press Enter, when the field loses focus, or when Settings closes with a change still in it, and a short "Saved" note is read out to screen readers. Line breaks, tabs and other control characters are removed and repeated spaces are collapsed, by the backend, before the name is saved and again before it goes into the reply instruction; what is left must be 1 to 60 characters. The page reads it with `GET /profile` once on load, with the email and whether the user is a guest. Until a name is set, the backend sends `null` and the page treats that as no name. When a name is set, the backend adds one short line with it to the instruction sent with each reply; it is never stored as a message.

## Chat

1. An empty draft is the home screen: the logo tile, a greeting, "What should I remember today?", the message box, and four cards with a "Learn more" link each: Memories you control, Every-reply preferences, Drafts ready to copy and Export your memories. For guests each card's link reads "Sign in to use this" and opens the sign-in page, which comes back to home. The cards are in two columns, and one on phones.
2. The greeting's first line follows the time of day on your computer and is picked once per visit, so it does not change while the page is open: "Good morning, Sam", "Good afternoon, Sam" or "Good evening, Sam" most of the time, otherwise "Welcome back, Sam" or "Where shall we start, Sam?", and only the last two between midnight and 5 in the morning. Only the first word of the name is used, so "Sam Example" is greeted as "Sam": spaces are trimmed, letters with accents are kept, and a first word longer than 24 characters is cut to 23 with an ellipsis. The sparkle follows it. The second line stays "What should I remember today?". From 768 px up a long name is shortened with an ellipsis, so the heading keeps to two lines.
3. Without a name the first line is "Welcome back". When there is no profile name and no account name either, a small "Add your name" link shows under the heading. It opens Settings in the sidebar, or the drawer on phones, with the name field focused. Guests see their own note there instead.
4. The first line stays hidden, with its space kept, until the profile has arrived, then fades in, so nothing moves when the name appears. If the backend has not answered after about a second and a half, it shows without the name.
5. Your messages are on the right in a warm bubble. Replies are on the left, without a bubble, next to the small logo tile, at a comfortable reading width.
6. Replies are streamed. Until the first piece arrives, three dots show that eRecall is thinking; they hold still when the system asks for reduced motion. Then the reply grows in place, with Markdown, draft cards and code blocks drawn as it arrives; a draft or code block that is not closed yet shows as far as it is written.
7. The message box grows with its text up to a limit, then scrolls. Enter sends, Shift+Enter adds a new line, and the round send button is disabled when the box is empty. While a reply is being written, the send button is a Stop button. Stop keeps the reply written so far, with a small "Stopped" note under it, also after a reload. Stopped before the first piece, the message shows "This message has no reply yet." Its "..." menu holds New conversation and Open Memories. After the first message the box moves to the bottom of the page and keeps focus.
8. A failed reply shows the error with a Retry button. A reply that fails partway through is not kept; the error shows in its place. When the backend kept the message and only the reply failed, Retry asks for the reply alone, so the message is stored once. When the backend could not be reached, the message is kept in view and Retry sends it. A conversation that ends with a message without a reply, for example after a reload, shows "This message has no reply yet." with the same Retry.
9. "Used N memories" is a small chip under a reply. It opens a panel that lists each memory sent, with the "Every reply" mark on the ones sent because of the switch, and a link to the Memories page.
10. The view follows the newest message and the reply while it grows, unless you have scrolled up to read.
11. When the reply is done, the conversation kept in memory and the order of the conversation list are brought up to date.
12. "New conversation" opens a draft that lives only in the page. It is saved, and shows up in the list, when its first message is sent, so clicking the button again never adds empty conversations. Opening `/?conversation=<id>` shows that conversation, and the address follows the open conversation. Opening `/` starts on the home screen.
13. Conversations already opened are kept in memory, up to 30. Going back to one shows it at once, then a fresh copy loads quietly from the backend and replaces it only if something changed. Deleting a conversation removes it from memory too.
14. While a conversation opens, the previous view stays on screen. If it takes longer than 150 ms, placeholder message lines take its place until the messages arrive.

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

## Keyboard shortcuts

1. Ctrl+K (Cmd+K on a Mac) opens the dialog with every conversation, with focus in its search box.
2. Ctrl+Shift+O (Cmd+Shift+O on a Mac) starts a new conversation.

They do nothing while focus is in a text field, so typing is never interrupted; Escape still works there as before. The Help panel lists them with the right keys for the computer in use.

## Accessibility

1. Every control can be reached and used with the keyboard, and keyboard focus always shows an accent ring. Tabs, buttons, links and chips show the ring for keyboard focus only, never after a mouse click or a tap, even when the page then moves focus; text fields keep it while you type. The message box is the one exception: when the page puts focus there, on load or after sending, it looks the same as before, and when the user clicks or tabs into it, its border turns a shade darker.
2. Icon buttons have labels for screen readers. The theme choice is a radio group, the Memories tabs are a tab list, the conversation menu, Tips, the message box menu, the account menu and the phone top bar menu are menus, the Settings, Help and profile panels are dialogs, and the drawer and the dialog with every conversation are modal dialogs.
3. No browser dialogs are used. Changes are announced to screen readers. A streamed reply is announced once, when it is complete, not piece by piece: while it grows, it is left out of what screen readers read.
4. A "Skip to content" link is the first thing focus reaches on every page.
5. When the system asks for reduced motion, transitions, the fade to and from the reading surface, the pressed effect and the thinking dots and placeholder lines hold still.
6. Every button and link answers a press at once with a slight shrink and dim, and hover changes take about 150 ms. Nothing waits for the backend before showing that a click was received.
7. The conversation list, the dialog with every conversation, the chat, the Memories page and the panels have thin scrollbars in the theme's colours. Browsers that cannot style scrollbars keep their own.

## Phones, tablets and other browsers

1. On touch screens, text fields, including the message box, the search boxes and the memory editor, use 16 px text, so phones do not zoom in when one is tapped. Text keeps its size when a phone is turned sideways.
2. Controls that show only on hover elsewhere, such as a conversation's "..." button and the Copy buttons, are always visible on touch screens.
3. On touch screens buttons, links, tabs, chips, menu items and conversation rows are at least 44 by 44 px. Links inside a sentence keep their size.
4. Full-height layouts use dynamic viewport units, which follow the browser's bars as they come and go; browsers without them use the plain window height. On phones the on-screen keyboard shrinks the page, so the message box stays above it.
5. The page reaches under the notch, rounded corners and home bar, and keeps its content inside the safe areas: the app, the drawer and the full-screen sheet all leave room for them.
6. Phones turned sideways and tablets in either direction get the same layout without overlap. In very short windows the home screen leaves out its logo, so the message box stays in view.
7. From 768 px up the home heading stays on two lines; its size follows the width of the column it sits in.
8. The tab icon is the drawn logo, with a 32 px PNG for browsers that do not show it, and a 180 px PNG for the iPhone and iPad home screen. Both PNGs are drawn from the same logo mark with the image response built into Next.js. Phone browsers colour their bars with the app's background colour in each theme, and follow the theme chosen in Settings.
9. Where browsers differ, the app has a fallback: the app clips its content with `overflow: clip` and falls back to `hidden`; scrollbars use `scrollbar-width` and `scrollbar-color` where supported and the older scrollbar styling elsewhere; dynamic viewport units fall back to the window height; the home heading's size falls back to one based on the window width; and the dialogs move focus themselves rather than relying on the browser. No blur effects or `:has` selectors are used.

## What is here

1. `src/app/`: the root layout with the theme and sidebar scripts, the chat home page, the Memories page in `memories/`, the sign-in page in `sign-in/`, and the colour variables and global styles in `globals.css`.
2. `src/app/icon.svg`, `icon1.tsx` and `apple-icon.tsx`, with `src/lib/icon-image.tsx`: the browser tab icon, the logo on its tile, and the PNG tab and home screen icons drawn from the same mark.
3. `src/components/app-shell.tsx` and `shell-context.tsx`: the check that someone is signed in, the layout with the glow, the sidebar's collapsed and drawer states, where focus goes when they change, and the keyboard shortcuts, and the state the layout shares: the surface behind the chat, the open panel and a prompt picked from Tips.
4. `src/components/sidebar.tsx`, `sidebar-strip.tsx`, `account-row.tsx`, `settings-panel.tsx`, `settings-controls.tsx`, `all-conversations.tsx` and `conversation-item.tsx`: the sidebar with its features and recent conversations, the collapsed icon strip, the account row at the bottom, the Settings panel above the account row with its pages, the rows and controls of the Settings items, the dialog with every conversation, and each conversation with its menu and delete confirmation.
5. `src/components/conversations-context.tsx`: the conversation list and the open conversation, shared by the sidebar and the chat.
6. `src/components/site-header.tsx`, `top-bar-panels.tsx`, `menu-button.tsx`, `backend-status.tsx` and `theme-switch.tsx`: the top bar, the Help and account panels, the small menus, the status dot and the theme choice.
7. `src/components/chat.tsx`, `welcome.tsx`, `thinking-indicator.tsx` and `memories-used.tsx`: the chat with its message box, the home screen with its greeting and cards, the thinking dots and the memories chip with its panel.
8. `src/components/profile-context.tsx` and `name-field.tsx`: the profile, email and guest flag shared by the greeting, the account row and button and the account panel, and "Your name" in Settings.
9. `src/components/sign-in-form.tsx` and `use-auth.ts`: the sign-in page's form, and the hook that gives the sign-in state to components.
10. `src/components/memories-view.tsx`, `memory-list.tsx` and `memory-card.tsx`: the Memories page, with its note for guests, with its tabs, search and filters, and each memory card.
11. `src/components/message-markdown.tsx` and `copy-button.tsx`: replies as Markdown, with draft cards, code blocks and their Copy buttons.
12. `src/components/every-reply-mark.tsx`, `logo-mark.tsx`, `icons.tsx` and `ui.ts`: the "Every reply" mark, the eRecall logo and its tiles, small inline icons, and shared button and field styles.
13. `src/components/use-narrow-screen.ts`: tells whether the screen is narrower than 768 px.
14. `src/lib/api.ts`: the one module that calls the backend, apart from starting a guest session in `auth.ts`. Every request goes through it and carries the sign-in token; components and pages never call `fetch`. It also reads streamed replies: `streamMessage` and `streamReply` post to the streaming endpoints with `fetch` and read the server-sent events with a stream reader, since `EventSource` cannot post. An `AbortController` stops a reply.
15. `src/lib/auth.ts`: signing in with Supabase or the fake provider, guest sessions, the token for requests, sign-in errors in plain words, where to go after signing in, and what a 401 does.
16. `src/lib/account.ts`: the account row's two lines.
17. `src/lib/conversations.ts` and `history.ts`: titles, date grouping, ordering and search for conversations, how many recent ones fit in the sidebar and how much room the Settings panel takes, and the grouped search in the dialog with every conversation.
18. `src/lib/memory-filters.ts`: tab counts, search and type filters for memories.
19. `src/lib/plain-text.ts`: turns Markdown source into plain text for copying a `draft` card.
20. `src/lib/theme.ts`: reading, saving and applying the theme, the dark default, and the script that runs before paint.
21. `src/lib/menu-keys.ts`: which item the arrow keys, Home and End move to in menus and the theme choice.
22. `src/lib/docs.ts`: links to the documentation.
23. `src/lib/conversation-cache.ts`: the conversations kept in memory, and the check for whether a fresh copy changed anything.
24. `src/lib/shortcuts.ts`: the keyboard shortcuts, which key presses they answer to, and when they wait because someone is typing.
25. `src/lib/greeting.ts`: the greeting on the home screen, picked once per visit from the time of day, the first name it uses, and when "Add your name" shows.
26. `src/lib/home-cards.ts`: the four home screen cards, and the link under each: "Learn more", or "Sign in to use this" for a guest.
27. `src/lib/settings-items.ts`: every Settings item, its kind, the page it sits in, and whether it is available.
28. `src/lib/spelling.ts`, with `src/components/use-spelling.ts`: the Auto-correct spelling setting.
29. `src/lib/export-memories.ts`: downloading the memory export, for the Memories page and Settings.
30. `src/lib/sidebar-state.ts`: reading, saving and applying the sidebar's collapsed choice, and the script that runs before paint.
31. `src/lib/plan.ts`: whether the user has upgraded, which is always no for now.
32. `src/lib/errors.ts` and `config.ts`: error text for failed requests, `NEXT_PUBLIC_API_URL` and the sign-in settings.
33. `src/lib/*.test.ts`: unit tests for the helpers, run with Vitest, with `auth-test-helpers.ts`, a browser stand-in for the sign-in tests.
34. `package.json`, `package-lock.json` and `vitest.config.mts`: dependencies, scripts and the test set-up.
35. `.nvmrc`: the Node.js major version, 26.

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

The build works without the Supabase values and then uses the fake provider.

`npm run test` runs the unit tests for date grouping, conversation search, memory search and filters, plain-text copy, the theme default and the script that applies it, menu keys, documentation links, the conversation cache, the keyboard shortcuts, how many recent conversations fit in the sidebar, with Settings open or closed, the Settings panel's share of the sidebar, the search in the dialog with every conversation, the greeting with its first-name rule and the "Add your name" link, the Settings list with its pages inside pages and what guests see, the spelling setting, the sidebar's collapsed choice, the sign-in state with the fake provider and guests, the token on every request, the 401 redirect, and the account row's lines. CI runs the same commands on every pull request.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:8000` | Base URL of the backend API. |
| `NEXT_PUBLIC_AUTH_PROVIDER` | `fake` | `fake` or `supabase`. `supabase` is used only when the next two are set. |
| `NEXT_PUBLIC_SUPABASE_URL` | none | The Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | none | The project's publishable key, which is meant for browsers. Never a secret key. |
| `NEXT_PUBLIC_AUTH_GOOGLE` | none | `true` shows "Continue with Google". |

`NEXT_PUBLIC_` variables are read when the app is built, so rebuild after changing one. Keep local values in `.env.local`, which git ignores; `.env.example` lists them all with empty values.

See [Development workflow](../docs/development.md) for setting up both apps together.
