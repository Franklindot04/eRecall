"""JSON log lines for the backend and its commands.

Each line is one JSON object with time, level, logger and message, and
trace_id when a span is active. An exception adds its type and the file,
line and function of each frame, never its message, because an exception
message can hold the text of a database row or a request.
"""

import json
import logging
import sys
import traceback
from datetime import UTC, datetime
from types import TracebackType

from opentelemetry import trace

_HANDLER_MARK = "_erecall_json_handler"

# Libraries whose own lines go through the JSON handler instead of their own.
_ROUTED_LOGGERS = ("uvicorn", "uvicorn.error", "uvicorn.access")


def current_trace_id() -> str | None:
    """The id of the active trace as 32 hex characters, or None when there is none."""
    context = trace.get_current_span().get_span_context()
    if not context.is_valid:
        return None
    return format(context.trace_id, "032x")


def _frames(tb: TracebackType | None) -> list[str]:
    return [
        f"{frame.filename}:{frame.lineno} in {frame.name}" for frame in traceback.extract_tb(tb)
    ]


class JsonFormatter(logging.Formatter):
    """Formats a record as one JSON object on one line."""

    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, object] = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        trace_id = current_trace_id()
        if trace_id is not None:
            entry["trace_id"] = trace_id
        if record.exc_info and record.exc_info[0] is not None:
            entry["error_type"] = record.exc_info[0].__name__
            entry["stack"] = _frames(record.exc_info[2])
        return json.dumps(entry, ensure_ascii=False)


def setup_logging(level: int = logging.INFO) -> None:
    """Send every log record to standard error as a JSON line.

    Used by the app and by every command. Safe to call more than once: it
    replaces only the handler it added before and leaves other handlers, such
    as the ones pytest adds, in place. The uvicorn access line is turned off,
    because the app writes its own request line with the route, status,
    duration and trace id.
    """
    root = logging.getLogger()
    for handler in list(root.handlers):
        if getattr(handler, _HANDLER_MARK, False):
            root.removeHandler(handler)

    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(JsonFormatter())
    setattr(handler, _HANDLER_MARK, True)
    root.addHandler(handler)
    root.setLevel(level)

    for name in _ROUTED_LOGGERS:
        routed = logging.getLogger(name)
        routed.handlers.clear()
        routed.propagate = True
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
    logging.getLogger("httpx").setLevel(logging.WARNING)
