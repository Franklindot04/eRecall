# Development Workflow

This page covers how work on eRecall is done. Tooling is added only when there is code for it to check.

## Local development

There is nothing to run yet. Setup steps will be added here in Stage 2, when the backend and frontend skeletons arrive. Local services will listen on 127.0.0.1.

## Formatting and linting

Formatters and linters arrive with the code they check:

1. TypeScript formatting and linting for the frontend.
2. Python formatting, linting and type checks for the backend.
3. Markdown checks once there are enough docs to need them.

## Testing

Tests grow with the risk of the code:

1. Unit tests for domain logic and provider interfaces.
2. Contract tests for shared schemas.
3. Integration tests for storage, retrieval and the API.
4. Browser tests for the main user flows once a client exists.
5. Regression tests for memory extraction, retrieval and upkeep.

## Configuration and secrets

1. Use environment variables for configuration.
2. Keep `.env` files local. They are ignored by git.
3. Add a `.env.example` with placeholder values only when code needs it.
4. Never commit real credentials, tokens, private keys or user data.

## Dependencies

1. Use the standard library or the framework before adding a package.
2. Write an ADR when a dependency shapes the design.
3. Do not add a service or library before the stage that needs it.
4. Weigh security, upkeep, portability and cost.

## Documentation

1. [README](../README.md): project overview.
2. [Architecture](architecture.md): system shape and boundaries.
3. [Roadmap](roadmap.md): the stages.
4. [Repository structure](repository-structure.md): what each folder is for.
5. [ADRs](adr/README.md): decisions with long-term effects.
6. [Contributing](../CONTRIBUTING.md) and [Security](../SECURITY.md): how to take part and how to report problems.

## Pull requests

Every pull request links an issue, uses the template headings and stays small. Update the docs when behavior, architecture or the contributor workflow changes. See [CONTRIBUTING.md](../CONTRIBUTING.md).
