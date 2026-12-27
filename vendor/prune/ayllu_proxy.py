"""Run the upstream PRUNE proxy with an Ayllu-only credential and parent lifetime."""

import hmac
import os
from pathlib import Path
import re
import sys
from contextvars import ContextVar
from socketserver import TCPServer
from threading import Thread

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ayllu_prune import cli
from engine.proxy import PruneProxyHandler, PruneProxyServer
from engine import proxy

key = os.environ.pop("AYLLU_PRUNE_PROXY_KEY").encode("ascii")
header = "X-Ayllu-Prune-Key"
scope_header = "X-Ayllu-Prune-Scope"
scope_dir = Path(os.environ.pop("AYLLU_PRUNE_STATS_DIR"))
scope = ContextVar("ayllu_prune_scope", default="")
record_run = proxy.record_run
handle = PruneProxyHandler._handle_request_inner
serve = PruneProxyServer.serve_forever


def bind_local(self):
    # HTTPServer normally resolves the hostname via reverse DNS. The Ayllu
    # endpoint is already a numeric loopback address, even when offline.
    TCPServer.server_bind(self)
    self.server_name, self.server_port = self.server_address[:2]


def authorized(self):
    provided = self.headers.get(header, "").encode("latin-1")
    if not hmac.compare_digest(key, provided):
        self._send_local_json(403, {"error": "forbidden"})
        return
    del self.headers[header]
    valor = self.headers.get(scope_header, "")
    del self.headers[scope_header]
    token = scope.set(valor if re.fullmatch(r"[0-9a-f]{64}", valor) else "")
    try:
        handle(self)
    finally:
        scope.reset(token)


def record_scoped(**kwargs):
    if scope.get():
        kwargs["env"] = {**os.environ, "PRUNE_STATS_PATH": str(scope_dir / (scope.get() + ".jsonl"))}
    record_run(**kwargs)


def serve_until_parent_closes(self, *args, **kwargs):
    def stop():
        sys.stdin.buffer.read()
        self.shutdown()

    Thread(target=stop, daemon=True).start()
    return serve(self, *args, **kwargs)


PruneProxyHandler._handle_request_inner = authorized
proxy.record_run = record_scoped
PruneProxyServer.server_bind = bind_local
PruneProxyServer.serve_forever = serve_until_parent_closes
raise SystemExit(cli.main())
