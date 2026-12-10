"""The metrics the backend records, and the tracer its spans come from.

Both come from the OpenTelemetry API. Until setup_telemetry sets up the SDK,
they do nothing, so recording costs almost nothing and nothing is sent.
Attributes hold counts, kinds, decisions, model names and status codes only.
"""

from opentelemetry import metrics, trace

INSTRUMENTATION_NAME = "erecall"

tracer = trace.get_tracer(INSTRUMENTATION_NAME)
meter = metrics.get_meter(INSTRUMENTATION_NAME)

_LATENCY_BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0, 30.0, 60.0)
_COUNT_BUCKETS = (0, 1, 2, 3, 4, 5, 10, 20, 50)

replies_sent = meter.create_counter(
    "erecall.replies",
    description="Chat replies sent to the user.",
)
reply_duration = meter.create_histogram(
    "erecall.reply.duration",
    unit="s",
    description="Time to answer one chat message, from storing it to storing the reply.",
    explicit_bucket_boundaries_advisory=_LATENCY_BUCKETS,
)
provider_errors = meter.create_counter(
    "erecall.provider.errors",
    description="Failed chat and embedding provider calls, by provider and kind of failure.",
)
memory_decisions = meter.create_counter(
    "erecall.memories",
    description="New memory candidates by outcome: stored, skipped or replaced.",
)
memories_used = meter.create_histogram(
    "erecall.retrieval.memories_used",
    description="Memories sent with one chat reply.",
    explicit_bucket_boundaries_advisory=_COUNT_BUCKETS,
)
extraction_failures = meter.create_counter(
    "erecall.extraction.failures",
    description="Memory extractions that failed, by reason.",
)
