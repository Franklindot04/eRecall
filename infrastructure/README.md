# Infrastructure

This folder holds container, deployment, observability and operations files.

## What is here

1. `postgres/init/01-create-test-database.sql`: creates the `erecall_test` database. `compose.yaml` at the repository root mounts this folder into the database container, which runs it once when its volume is first created.
2. `grafana/provisioning/dashboards.yaml`: tells Grafana to load every dashboard in `/otel-lgtm/erecall-dashboards` into a folder called eRecall.
3. `grafana/dashboards/erecall.json`: the eRecall dashboard. `compose.yaml` mounts this folder at `/otel-lgtm/erecall-dashboards`.

## Observability profile

`compose.yaml` has an `observability` profile with one service, `observability`, from the `grafana/otel-lgtm:0.42.0` image. It holds an OpenTelemetry collector, Prometheus for metrics, Tempo for traces, Loki for logs and Grafana, in one container. The backend sends traces and metrics; its logs stay on standard error. Its ports are bound to 127.0.0.1 only:

| Port | What it is |
| --- | --- |
| 127.0.0.1:3001 | Grafana. The frontend uses 3000, so Grafana is mapped to 3001. |
| 127.0.0.1:4318 | OTLP over HTTP. Set `ERECALL_OTEL_ENDPOINT` to `http://127.0.0.1:4318`, the default. |

Start and stop it from the repository root:

```bash
docker compose --profile observability up -d
docker compose --profile observability stop observability
```

`docker compose up -d db` starts only the database, as before. The container keeps no volume, so its traces and metrics are gone when it is removed.

Grafana opens without a sign-in, which is safe only because it listens on 127.0.0.1. Open http://127.0.0.1:3001 and go to Dashboards, eRecall, eRecall.

## Dashboard

The eRecall dashboard reads the Prometheus data source and shows the `erecall-backend` service:

1. Replies sent, memories by outcome (stored, skipped, replaced) and provider errors, as totals since the backend started.
2. Reply rate, in replies per minute.
3. Reply latency, p50 and p95, from the `erecall.reply.duration` histogram.
4. Provider errors per minute, by provider (chat or embedding) and kind of failure.
5. Memories stored, skipped and replaced per minute.
6. Memories used per reply, the average and p95.
7. Extraction failures per minute, by reason.

Traces are in Explore, with the Tempo data source: search for `service.name = erecall-backend`. Each request log line of the backend holds the trace id of its request.

To change the dashboard, edit `grafana/dashboards/erecall.json`. Grafana reads the folder again every few seconds. The dashboard cannot be saved from the Grafana page, so the file stays the only copy.

No hosting provider has been chosen yet. That choice is made in Stage 8, weighing portability, security, simplicity and cost.
