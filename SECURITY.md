# Security Policy

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability.

Report it privately in one of two ways:

1. Email `ajerofranklin_dev@proton.me`.
2. Use GitHub private vulnerability reporting from the Security tab of this repository.

Include what you found, the affected area, steps to reproduce if you have them, and the likely impact.

## Security rules for this project

eRecall will store conversations and memories, which are sensitive user data. The code added in later stages follows these rules:

1. Never commit secrets, credentials, private keys, tokens or user data.
2. Load configuration from environment variables or a secret store.
3. Keep authentication and authorization boundaries explicit.
4. Give databases, providers and services the least access they need.
5. Treat stored memory as sensitive data.
6. Give users a way to correct and delete their stored memories.
7. Do not log raw user input, credentials, provider responses or memory records.
8. Validate input and output at service boundaries.
9. Check a dependency's security and upkeep before adding it.

## Supported versions

There is no release yet. Supported versions will be listed here once the first release exists.
