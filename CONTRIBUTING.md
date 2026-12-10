# Contributing to eRecall

Thanks for your interest in eRecall. The project is early, so small and focused changes are the easiest to review.

## Current stage

The project is in Stage 1: Repository foundation. There is no application code yet. See the [roadmap](docs/roadmap.md) for what comes next.

## Workflow

1. Every change starts from an issue. Open one, or pick an existing one, before writing code or docs.
2. For larger or architectural changes, agree on the approach in the issue first.
3. Create a branch from `main` using the naming rules below.
4. Keep the pull request small and limited to the issue.
5. Update docs and tests when behavior, interfaces or the contributor workflow change.
6. Do not commit secrets, credentials, private data or build output.

## Branch names

Use `<type>/<short-description>` in lower-case kebab-case.

Types:

1. `feature`
2. `fix`
3. `docs`
4. `refactor`
5. `test`
6. `ci`
7. `chore`
8. `release`
9. `hotfix`

Examples:

1. `feature/memory-retrieval`
2. `fix/chat-timeout`
3. `docs/setup-guide`

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/). Write the message in lower case and in the imperative, and end it with the issue reference.

Example:

```text
feat: add memory retrieval (#5)
```

## Labels

Every issue gets:

1. One type label: `bug`, `documentation` or `enhancement`.
2. One or more area labels: `area: backend`, `area: frontend`, `area: memory`, `area: ci`, `area: infrastructure`, `area: observability`, `area: security`.

Roadmap stage issues also carry the `stage` label.

## Pull requests

1. Fill in every heading of the [pull request template](.github/pull_request_template.md).
2. Link the issue by number, for example #5. Do not use "Closes"; the issue is closed by hand once its checks pass.
3. Leave out unrelated refactors and formatting changes.
4. Pull requests are merged with a merge commit after checks pass.

## Development notes

See [docs/development.md](docs/development.md) for configuration, testing, dependency and documentation rules.

## Architecture decisions

Architecture decisions go in [docs/adr](docs/adr/README.md). Keep each record to one decision and follow the existing format.

## Conduct

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
