#!/bin/zsh
set -eu
cd -- "${0:A:h}"
if [[ ! -r dist/index.html ]]; then
  echo '未找到 dist/index.html，请先构建游戏。'
  exit 1
fi
exec /usr/bin/python3 - "$@" <<'PY'
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from pathlib import Path
import errno, sys, webbrowser
from urllib.request import urlopen

root = Path("dist").resolve()
host, port = "127.0.0.1", 4178
url = f"http://{host}:{port}/"
launch = "--no-open" not in sys.argv

class LocalGame(SimpleHTTPRequestHandler):
    def list_directory(self, path):
        self.send_error(404)
    def log_message(self, *args):
        pass

handler = partial(LocalGame, directory=str(root))
try:
    server = ThreadingHTTPServer((host, port), handler)
except OSError as error:
    if error.errno != errno.EADDRINUSE:
        raise
    try:
        with urlopen(url + "version.json", timeout=1) as response:
            running = response.read(4096) == (root / "version.json").read_bytes()
    except OSError:
        running = False
    if running:
        print("游戏已在运行", url)
        if launch:
            webbrowser.open(url)
        sys.exit(0)
    server = ThreadingHTTPServer((host, 0), handler)
    url = f"http://{host}:{server.server_port}/"
print("Velocity Zero   " + url + "\n游戏运行时请保留这个窗口。按 Control + C 退出。", flush=True)
with server:
    if launch:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
PY
