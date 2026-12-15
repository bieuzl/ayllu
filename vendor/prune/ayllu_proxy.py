"""Run the upstream PRUNE proxy with an Ayllu-only credential and parent lifetime."""

import hmac
import os
from pathlib import Path
import sys
from threading import Thread

sys.path.insert(0, str(Path(__file__).resolve().parent / "plugins" / "prune-engine"))
import cli
from engine.proxy import PruneProxyHandler, PruneProxyServer

key = os.environ.pop("AYLLU_PRUNE_PROXY_KEY").encode("ascii")
header = "X-Ayllu-Prune-Key"
handle = PruneProxyHandler._handle_request_inner
serve = PruneProxyServer.serve_forever


def authorized(self):
    provided = self.headers.get(header, "").encode("latin-1")
    if not hmac.compare_digest(key, provided):
        self._send_local_json(403, {"error": "forbidden"})
        return
    del self.headers[header]
    handle(self)


def serve_until_parent_closes(self, *args, **kwargs):
    def stop():
        sys.stdin.buffer.read()
        self.shutdown()

    Thread(target=stop, daemon=True).start()
    return serve(self, *args, **kwargs)


PruneProxyHandler._handle_request_inner = authorized
PruneProxyServer.serve_forever = serve_until_parent_closes
raise SystemExit(cli.main())
