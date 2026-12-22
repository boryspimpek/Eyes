"""Serwer deweloperski z auto-odświeżaniem (tylko biblioteka standardowa).

Serwuje ten folder. Do każdej strony HTML dokleja mały skrypt, który
przeładowuje stronę, gdy zmieni się dowolny plik w projekcie.

Użycie:  python dev_server.py [port]
"""
import os
import sys
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5500
SKIP_DIRS = {'.git', '.vscode', '__pycache__', 'node_modules'}

RELOAD_JS = b"""
<script>
(() => {
  let broken = false;
  const es = new EventSource('/__reload');
  es.onmessage = () => location.reload();
  es.onerror = () => { broken = true; };
  es.onopen = () => { if (broken) location.reload(); }; // serwer wstal po restarcie
})();
</script>
"""


def snapshot():
    """Mapa plik -> czas modyfikacji dla całego projektu."""
    state = {}
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            p = os.path.join(dirpath, name)
            try:
                state[p] = os.stat(p).st_mtime_ns
            except OSError:
                pass
    return state


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        if self.path == '/__reload':
            return self.serve_events()

        path = self.translate_path(self.path)
        if os.path.isdir(path):
            path = os.path.join(path, 'index.html')
        if path.endswith('.html') and os.path.isfile(path):
            return self.serve_html(path)
        return super().do_GET()

    def serve_html(self, path):
        body = Path(path).read_bytes()
        marker = b'</body>'
        i = body.lower().rfind(marker)
        body = body[:i] + RELOAD_JS + body[i:] if i >= 0 else body + RELOAD_JS
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def serve_events(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        before = snapshot()
        try:
            while True:
                time.sleep(0.4)
                now = snapshot()
                if now != before:
                    time.sleep(0.15)  # daj edytorowi dokończyć zapis
                    self.wfile.write(b'data: reload\n\n')
                    self.wfile.flush()
                    return
                self.wfile.write(b': ping\n\n')  # wykrywa zamkniętą kartę
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def log_message(self, fmt, *args):
        if getattr(self, 'path', '') != '/__reload':
            super().log_message(fmt, *args)


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    server.daemon_threads = True
    print(f'Serwer: http://localhost:{PORT}  (Ctrl+C = stop)')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
