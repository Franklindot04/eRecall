"""Set up OpenTelemetry tracing and metrics when ERECALL_OTEL_ENABLED is true.

When it is false, nothing here runs: no provider, exporter or instrumentation
is set up and nothing is sent.

Spans and metrics never hold message text, memory text, prompts, replies or
keys. The libraries are set up so that they record no request or response
bodies, no headers and no SQL parameters, and exception messages are removed
from spans before they leave the process, because an exception message can
hold the text of a database row.
"""

import logging
from collections.abc import Sequence

from fastapi import FastAPI
from opentelemetry import metrics, trace
from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import Event, ReadableSpan, TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, SpanExporter, SpanExportResult
from opentelemetry.trace import Status
from sqlalchemy.ext.asyncio import AsyncEngine

from app.config import Settings

logger = logging.getLogger(__name__)

SERVICE_NAME = "erecall-backend"
METRIC_EXPORT_INTERVAL_MS = 10_000


def _without_exception_text(span: ReadableSpan) -> ReadableSpan:
    """A copy of the span whose exception events keep only the exception type."""
    events = []
    for event in span.events:
        if event.name == "exception":
            kept = {}
            error_type = (event.attributes or {}).get("exception.type")
            if error_type is not None:
                kept["exception.type"] = error_type
            events.append(Event("exception", kept, event.timestamp))
        else:
            events.append(event)
    return ReadableSpan(
        name=span.name,
        context=span.context,
        parent=span.parent,
        resource=span.resource,
        attributes=span.attributes,
        events=events,
        links=span.links,
        kind=span.kind,
        status=Status(span.status.status_code),
        start_time=span.start_time,
        end_time=span.end_time,
        instrumentation_scope=span.instrumentation_scope,
    )


class ContentFreeSpanExporter(SpanExporter):
    """Removes exception messages and status descriptions, then hands spans on."""

    def __init__(self, exporter: SpanExporter) -> None:
        self._exporter = exporter

    def export(self, spans: Sequence[ReadableSpan]) -> SpanExportResult:
        return self._exporter.export([_without_exception_text(span) for span in spans])

    def shutdown(self) -> None:
        self._exporter.shutdown()

    def force_flush(self, timeout_millis: int = 30_000) -> bool:
        return self._exporter.force_flush(timeout_millis)


class Telemetry:
    """The providers set up for this process, so they can be flushed at shutdown."""

    def __init__(self, tracer_provider: TracerProvider, meter_provider: MeterProvider) -> None:
        self.tracer_provider = tracer_provider
        self.meter_provider = meter_provider

    def shutdown(self) -> None:
        self.tracer_provider.shutdown()
        self.meter_provider.shutdown()


_telemetry: Telemetry | None = None


def setup_telemetry(settings: Settings) -> Telemetry | None:
    """Set up tracing and metrics once per process. Returns None when they are off."""
    global _telemetry
    if not settings.otel_enabled:
        return None
    if _telemetry is not None:
        return _telemetry

    endpoint = settings.otel_endpoint.rstrip("/")
    resource = Resource.create({"service.name": SERVICE_NAME})

    tracer_provider = TracerProvider(resource=resource)
    tracer_provider.add_span_processor(
        BatchSpanProcessor(ContentFreeSpanExporter(OTLPSpanExporter(f"{endpoint}/v1/traces")))
    )
    reader = PeriodicExportingMetricReader(
        OTLPMetricExporter(f"{endpoint}/v1/metrics"),
        export_interval_millis=METRIC_EXPORT_INTERVAL_MS,
    )
    meter_provider = MeterProvider(resource=resource, metric_readers=[reader])

    trace.set_tracer_provider(tracer_provider)
    metrics.set_meter_provider(meter_provider)
    # No request or response hooks: the hooks are the only way this
    # instrumentation could read bodies, so none are recorded.
    HTTPXClientInstrumentor().instrument()  # type: ignore[no-untyped-call]

    _telemetry = Telemetry(tracer_provider, meter_provider)
    logger.info("Telemetry is on, sending to %s", endpoint)
    return _telemetry


def instrument_app(application: FastAPI, engine: AsyncEngine) -> None:
    """Trace HTTP requests and SQL statements.

    No headers are captured, the inner receive and send spans are left out,
    and SQL is recorded as statement text with placeholders: parameters are
    never recorded and no comment is added to the SQL.
    """
    FastAPIInstrumentor.instrument_app(
        application,
        exclude_spans=["receive", "send"],
        http_capture_headers_server_request=[],
        http_capture_headers_server_response=[],
    )
    SQLAlchemyInstrumentor().instrument(  # type: ignore[no-untyped-call]
        engine=engine.sync_engine, enable_commenter=False
    )
