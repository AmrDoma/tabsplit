"""Public-demo abuse limits: request size caps and per-client rate limits.

The ranking endpoints run a cross-encoder on CPU, so an unthrottled client could pin
every core. Limits are per client IP; behind cloudflared every request arrives from
loopback, so CF-Connecting-IP is trusted only in that case.
"""
from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from typing import Awaitable, Callable, Dict, List, Mapping, Tuple

from starlette.requests import Request
from starlette.responses import JSONResponse, Response

LOOPBACK = {"127.0.0.1", "::1"}


def client_ip(request: Request) -> str:
    remote = request.client.host if request.client else ""
    cf_ip = request.headers.get("cf-connecting-ip", "")
    if remote in LOOPBACK and cf_ip and len(cf_ip) < 64:
        return cf_ip
    return remote


@dataclass
class SlidingWindowLimiter:
    """Allows `limit` hits per `window_seconds` per key."""

    limit: int
    window_seconds: float
    _hits: Dict[str, List[float]] = field(default_factory=dict)
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def allow(self, key: str, now: float | None = None) -> bool:
        current = time.monotonic() if now is None else now
        with self._lock:
            recent = [t for t in self._hits.get(key, []) if current - t < self.window_seconds]
            allowed = len(recent) < self.limit
            if allowed:
                recent.append(current)
            self._hits[key] = recent
            if len(self._hits) > 20_000:
                stale = [k for k, v in self._hits.items() if not v or current - v[-1] > self.window_seconds]
                for k in stale:
                    del self._hits[k]
            return allowed


@dataclass(frozen=True)
class RouteLimit:
    method: str
    path: str
    limiter: SlidingWindowLimiter


def build_guard(
    *,
    max_body_bytes: int,
    route_limits: Tuple[RouteLimit, ...],
    global_limit: SlidingWindowLimiter,
    body_overrides: Mapping[str, int] | None = None,
) -> Callable[[Request, Callable[[Request], Awaitable[Response]]], Awaitable[Response]]:
    overrides = dict(body_overrides or {})

    async def guard(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        if request.method == "OPTIONS":  # CORS preflights carry no payload; don't charge them
            return await call_next(request)
        ip = client_ip(request)
        if not global_limit.allow(ip):
            return JSONResponse({"detail": "Too many requests. Please slow down."}, status_code=429)
        for rule in route_limits:
            if request.method == rule.method and request.url.path == rule.path and not rule.limiter.allow(ip):
                return JSONResponse({"detail": "Rate limit reached for this demo. Try again in a minute."}, status_code=429)
        if request.method in {"POST", "PUT", "PATCH"}:
            cap = overrides.get(request.url.path, max_body_bytes)
            raw_len = request.headers.get("content-length")
            if raw_len is None:
                # Chunked bodies have no length to check up front; the demo clients always send one.
                return JSONResponse({"detail": "Content-Length required."}, status_code=411)
            try:
                size = int(raw_len)
            except ValueError:
                return JSONResponse({"detail": "Invalid Content-Length."}, status_code=400)
            if size > cap:
                return JSONResponse({"detail": "Request too large for this demo."}, status_code=413)
        return await call_next(request)

    return guard
