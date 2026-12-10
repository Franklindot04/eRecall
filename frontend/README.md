# Frontend

This folder holds the eRecall client application, built with Next.js, TypeScript and Tailwind CSS.

Right now it is a single page. It shows the project name, a one-line description and whether the backend answers on `/health`.

## What is here

1. `src/app/`: the App Router layout, home page and global styles.
2. `src/components/backend-status.tsx`: calls the backend `/health` endpoint from the browser and shows `Backend: ok` or `Backend: unreachable`.
3. `src/lib/config.ts`: reads `NEXT_PUBLIC_API_URL`.
4. `package.json` and `package-lock.json`: dependencies and scripts.
5. `.nvmrc`: the Node.js major version, 26.

## Requirements

1. Node.js 26. With nvm, run `nvm use` in this folder.
2. npm, which comes with Node.js.

## Run it

```bash
npm ci
npm run dev
```

The app listens on http://127.0.0.1:3000. Start the backend first so the status line shows `Backend: ok`.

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
