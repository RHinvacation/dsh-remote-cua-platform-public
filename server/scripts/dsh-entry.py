#!/usr/bin/env python3
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
"""Fixed entry: 302 to the current dsh web token URL on this host."""
import http.server
import os
import re
import socketserver

LOG = "/root/.dsh-web.log"
TOKEN_RE = re.compile(r"token=([A-Za-z0-9_-]+)")
BASE = os.environ.get("DSH_ENTRY_BASE", "https://your-domain.example")


def latest_token():
    try:
        with open(LOG, "r", errors="ignore") as fh:
            found = TOKEN_RE.findall(fh.read())
        return found[-1] if found else None
    except OSError:
        return None


class Handler(http.server.BaseHTTPRequestHandler):
    server_version = "dsh-entry/1.0"
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        tok = latest_token()
        loc = BASE + "/" + ("?token=" + tok if tok else "")
        self.send_response(302)
        self.send_header("Location", loc)
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("Content-Length", "0")
        self.end_headers()

    do_HEAD = do_GET

    def log_message(self, fmt, *args):
        pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    port = int(os.environ.get("DSH_ENTRY_PORT", "8081"))
    with Server(("127.0.0.1", port), Handler) as httpd:
        print("dsh-entry listening 127.0.0.1:%d" % port, flush=True)
        httpd.serve_forever()
