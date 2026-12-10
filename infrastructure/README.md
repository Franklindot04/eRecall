# Infrastructure

This folder holds container, deployment, observability and operations files.

## What is here

1. `postgres/init/01-create-test-database.sql`: creates the `erecall_test` database. `compose.yaml` at the repository root mounts this folder into the database container, which runs it once when its volume is first created.

No hosting provider has been chosen yet. That choice is made in Stage 8, weighing portability, security, simplicity and cost.
