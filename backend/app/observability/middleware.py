"""One log line per HTTP request, with the route, status and duration."""

import logging
import time

from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger("app.requests")


class RequestLogMiddleware:
    """Logs "METHOD route status duration" once the response body is sent.

    The route is the path template, such as /conversations/{conversation_id},
    when one matched, so the line holds no query string and no request body.
    The line is written while the request span is still open, so it carries
    the trace id when tracing is on.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        started = time.perf_counter()
        status = 0

        async def send_and_log(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)
            if message["type"] == "http.response.body" and not message.get("more_body", False):
                route = getattr(scope.get("route"), "path", None) or scope["path"]
                duration_ms = (time.perf_counter() - started) * 1000
                logger.info("%s %s %s %.1f ms", scope["method"], route, status, duration_ms)

        await self.app(scope, receive, send_and_log)
