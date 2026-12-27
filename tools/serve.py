#!/usr/bin/env python3
"""Audio Arxiv uchun kichik static server.

python -m http.server dan farqi: HTTP Range so'rovlarini qo'llab-quvvatlaydi.
Ularsiz brauzer katta mp3 ichida oldinga/orqaga sakray olmaydi
(audio.seekable bo'sh bo'lib qoladi), ya'ni 5s tugmalari, seek bar va
transkript qatorini bosish ishlamaydi.

Ishlatish:
    python tools/serve.py                # http://localhost:8080
    python tools/serve.py --port 9000
    python tools/serve.py --directory .. # boshqa papkani uzatish
"""

import argparse
import os
import re
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)\s*$")
CHUNK = 1 << 16  # 64 KB


class RangeHandler(SimpleHTTPRequestHandler):
    # HTTP/1.1 kerak: keep-alive bo'lmasa brauzer har sakrashda yangi ulanadi
    protocol_version = "HTTP/1.1"

    def end_headers(self):
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")
        SimpleHTTPRequestHandler.end_headers(self)

    def do_GET(self):
        header = self.headers.get("Range")
        if not header:
            return SimpleHTTPRequestHandler.do_GET(self)

        path = self.translate_path(self.path)
        match = RANGE_RE.match(header.strip())
        if not match or not os.path.isfile(path):
            return SimpleHTTPRequestHandler.do_GET(self)

        size = os.path.getsize(path)
        first, last = match.group(1), match.group(2)

        if first == "":
            # "bytes=-500" => oxirgi 500 bayt
            tail = int(last or 0)
            if tail <= 0:
                return SimpleHTTPRequestHandler.do_GET(self)
            start, end = max(0, size - tail), size - 1
        else:
            start = int(first)
            end = int(last) if last else size - 1

        if start >= size:
            self.send_response(416)
            self.send_header("Content-Range", "bytes */%d" % size)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        end = min(end, size - 1)
        length = end - start + 1

        try:
            stream = open(path, "rb")
        except OSError:
            return SimpleHTTPRequestHandler.do_GET(self)

        with stream:
            self.send_response(206)
            self.send_header("Content-type", self.guess_type(path))
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
            self.send_header("Content-Length", str(length))
            self.end_headers()

            stream.seek(start)
            left = length
            while left > 0:
                chunk = stream.read(min(CHUNK, left))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    return  # brauzer sakradi va ulanishni uzdi - normal holat
                left -= len(chunk)

    def log_message(self, fmt, *args):
        # 206 lar juda ko'p bo'ladi; faqat xatolarni ko'rsatamiz
        code = args[1] if len(args) > 1 else ""
        if str(code).startswith(("4", "5")):
            SimpleHTTPRequestHandler.log_message(self, fmt, *args)


class QuietServer(ThreadingHTTPServer):
    """Brauzer sakraganda ulanish uziladi - bu normal, traceback kerak emas."""

    daemon_threads = True

    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionError, TimeoutError)):
            return
        ThreadingHTTPServer.handle_error(self, request, client_address)


def main():
    site_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    parser = argparse.ArgumentParser(description="Audio Arxiv static server")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--directory", default=site_root)
    parser.add_argument(
        "--no-auto-port",
        action="store_true",
        help="port band bo'lsa keyingisini sinamasin",
    )
    args = parser.parse_args()

    directory = os.path.abspath(args.directory)
    if not os.path.isfile(os.path.join(directory, "index.html")):
        print("Diqqat: %s ichida index.html yo'q." % directory)

    handler = partial(RangeHandler, directory=directory)
    port = args.port
    for attempt in range(1 if args.no_auto_port else 20):
        try:
            httpd = QuietServer(("", port + attempt), handler)
        except OSError:
            continue
        port += attempt
        break
    else:
        print("Bo'sh port topilmadi (%d dan boshlab)." % args.port)
        return 1

    print("Papka : %s" % directory)
    print("Manzil: http://localhost:%d" % port)
    print("To'xtatish: Ctrl-C")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nTo'xtatildi.")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
