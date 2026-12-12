import json
import logging
import sys
import uuid
from collections.abc import AsyncIterator, Iterator

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from opentelemetry import metrics, trace
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import InMemoryMetricReader
from opentelemetry.sdk.trace import Event, ReadableSpan, TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import Status, StatusCode

from app.config import Settings
from app.observability import (
    ContentFreeSpanExporter,
    JsonFormatter,
    instrument_app,
    setup_logging,
    setup_telemetry,
)
from tests.conftest import AUTH_HEADERS, CLEAR_TABLES, build_app


class _Recorder(logging.Handler):
    """Keeps every record, formatted as a JSON line at the moment it is logged."""

    def __init__(self) -> None:
        super().__init__(logging.DEBUG)
        self.setFormatter(JsonFormatter())
        self.records: list[logging.LogRecord] = []
        self.lines: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)
        self.lines.append(self.format(record))


@pytest.fixture(scope="module")
def telemetry() -> tuple[InMemorySpanExporter, InMemoryMetricReader]:
    """Global tracer and meter providers that keep everything in memory.

    OpenTelemetry allows the global providers to be set once per process.
    """
    spans = InMemorySpanExporter()
    tracer_provider = TracerProvider()
    tracer_provider.add_span_processor(SimpleSpanProcessor(spans))
    reader = InMemoryMetricReader()
    trace.set_tracer_provider(tracer_provider)
    metrics.set_meter_provider(MeterProvider(metric_readers=[reader]))
    return spans, reader


@pytest.fixture
def recorder() -> Iterator[_Recorder]:
    root = logging.getLogger()
    level = root.level
    handler = _Recorder()
    root.addHandler(handler)
    root.setLevel(logging.DEBUG)
    yield handler
    root.removeHandler(handler)
    root.setLevel(level)


@pytest.fixture
async def traced_app(
    test_settings: Settings, telemetry: tuple[InMemorySpanExporter, InMemoryMetricReader]
) -> AsyncIterator[FastAPI]:
    application = build_app(test_settings)
    instrument_app(application, application.state.engine)
    HTTPXClientInstrumentor().instrument()  # type: ignore[no-untyped-call]
    async with application.state.engine.begin() as connection:
        await connection.exec_driver_sql(CLEAR_TABLES)
    telemetry[0].clear()
    yield application
    HTTPXClientInstrumentor().uninstrument()  # type: ignore[no-untyped-call]
    SQLAlchemyInstrumentor().uninstrument()  # type: ignore[no-untyped-call]
    async with application.state.engine.begin() as connection:
        await connection.exec_driver_sql(CLEAR_TABLES)
    await application.state.engine.dispose()


async def test_message_and_memory_text_never_reach_logs_spans_or_metrics(
    traced_app: FastAPI,
    telemetry: tuple[InMemorySpanExporter, InMemoryMetricReader],
    recorder: _Recorder,
) -> None:
    spans, reader = telemetry
    marker = f"marker{uuid.uuid4().hex}"

    async with AsyncClient(
        transport=ASGITransport(app=traced_app), base_url="http://127.0.0.1", headers=AUTH_HEADERS
    ) as client:
        conversation = (await client.post("/conversations")).json()
        url = f"/conversations/{conversation['id']}/messages"
        # Extraction stores a goal holding the marker.
        first = await client.post(url, json={"content": f"I am learning {marker}."})
        # Retrieval finds that goal and sends it with the reply.
        second = await client.post(url, json={"content": f"Any tips for {marker}?"})
        # Reconciliation replaces the goal with the new fact.
        third = await client.post(url, json={"content": f"I've stopped learning {marker}."})
        memories = (await client.get("/memories", params={"status": "all"})).json()

    assert [r.status_code for r in (first, second, third)] == [201, 201, 201]
    assert [m["content"] for m in second.json()["memories_used"]] == [
        f"The user is learning {marker}."
    ]
    assert sorted((m["status"], m["content"]) for m in memories) == [
        ("active", f"The user has stopped learning {marker}."),
        ("archived", f"The user is learning {marker}."),
    ]

    # Logs: every record, its arguments and its JSON line.
    assert recorder.records
    for record in recorder.records:
        assert marker not in record.getMessage()
        assert marker not in repr(record.args)
    for line in recorder.lines:
        assert marker not in line
    request_lines = [json.loads(line) for line in recorder.lines if '"app.requests"' in line]
    assert len(request_lines) == 5
    assert all(len(line["trace_id"]) == 32 for line in request_lines)

    # Spans: names, attributes, events and resources, as they would be exported.
    finished = spans.get_finished_spans()
    names = {span.name for span in finished}
    assert {
        "chat.reply",
        "memory.retrieve",
        "memory.extract",
        "memory.reconcile",
        "embedding.request",
        "chat.provider.request",
    } <= names
    for span in finished:
        assert marker not in span.to_json()

    reconcile = [s for s in finished if s.name == "memory.reconcile"]
    assert any(
        (s.attributes or {}).get("erecall.reconcile.decision") == "replace" for s in reconcile
    )

    # Metrics: every data point and attribute.
    data = reader.get_metrics_data()
    assert data is not None
    exported = data.to_json()
    assert marker not in exported
    for name in (
        "erecall.replies",
        "erecall.reply.duration",
        "erecall.memories",
        "erecall.retrieval.memories_used",
    ):
        assert f'"{name}"' in exported


def test_telemetry_is_not_set_up_when_turned_off(test_settings: Settings) -> None:
    assert setup_telemetry(test_settings.model_copy(update={"otel_enabled": False})) is None


def test_log_lines_are_json_with_the_trace_id_when_a_span_is_open(
    telemetry: tuple[InMemorySpanExporter, InMemoryMetricReader],
) -> None:
    formatter = JsonFormatter()
    record = logging.LogRecord("app.test", logging.INFO, __file__, 1, "Stored %s", (3,), None)

    plain = json.loads(formatter.format(record))
    with trace.get_tracer("test").start_as_current_span("work") as span:
        traced = json.loads(formatter.format(record))

    assert set(plain) == {"time", "level", "logger", "message"}
    assert plain["level"] == "INFO"
    assert plain["logger"] == "app.test"
    assert plain["message"] == "Stored 3"
    assert traced["trace_id"] == format(span.get_span_context().trace_id, "032x")


def test_exception_lines_keep_the_type_and_frames_but_not_the_message() -> None:
    try:
        raise ValueError("private text")
    except ValueError:
        record = logging.LogRecord(
            "app.test", logging.ERROR, __file__, 1, "Failed", None, sys.exc_info()
        )

    line = JsonFormatter().format(record)

    assert "private text" not in line
    body = json.loads(line)
    assert body["error_type"] == "ValueError"
    assert body["stack"]


def test_exported_spans_lose_exception_messages() -> None:
    kept = InMemorySpanExporter()
    span = ReadableSpan(
        name="work",
        events=[
            Event(
                "exception",
                {"exception.type": "ValueError", "exception.message": "private text"},
            )
        ],
        status=Status(StatusCode.ERROR, "ValueError: private text"),
    )

    ContentFreeSpanExporter(kept).export([span])

    [exported] = kept.get_finished_spans()
    assert "private text" not in exported.to_json()
    assert exported.events[0].attributes == {"exception.type": "ValueError"}
    assert exported.status.status_code == StatusCode.ERROR


def test_setup_logging_replaces_only_its_own_handler() -> None:
    root = logging.getLogger()
    other = logging.NullHandler()
    root.addHandler(other)
    try:
        setup_logging()
        setup_logging()
        ours = [h for h in root.handlers if isinstance(h.formatter, JsonFormatter)]
        assert len(ours) == 1
        assert other in root.handlers
    finally:
        root.removeHandler(other)
