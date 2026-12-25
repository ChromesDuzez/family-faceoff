#!/usr/bin/env python3
"""Game server: serves the game files and relays messages between the host
console and any display windows, so a display can run on another computer
on the same Wi-Fi network.

    python3 server.py            # port 8765
    python3 server.py 9000       # another port

Standard library only.
"""
import json
import os
import queue
import socket
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
SERVER = None  # set in main(); used by the host's Quit button
ROOT = os.path.dirname(os.path.abspath(__file__))

clients = set()          # one queue per connected browser window
lock = threading.RLock()
last_view = None         # latest board state, sent to displays as they connect

# Phone buzzers. The server decides who was first, so the first tap to arrive wins.
# phones: whether phone buzzers are allowed (the host can turn them off when using physical buttons)
buzz = {"team": None, "name": None, "id": None, "seq": 0, "phones": True}
LOCAL = ("127.0.0.1", "::1", "::ffff:127.0.0.1")  # the Mac running the game (host console)


def buzz_state():
    with lock:
        return json.dumps({"type": "buzzState", **buzz})


def lan_ips():
    ips = set()
    try:  # the address this machine would use to reach the network (no packet is sent)
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith("127."))


def broadcast(data):
    with lock:
        for q in list(clients):
            q.put(data)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, *args):
        pass  # keep the terminal quiet

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # edits to questions show up on reload
        super().end_headers()

    def send_json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/stream":
            return self.stream()
        if path == "/api/info":
            ips = lan_ips()
            return self.send_json({
                "displayUrls": [f"http://{ip}:{PORT}/display.html" for ip in ips],
                "buzzerUrls": [f"http://{ip}:{PORT}/buzz" for ip in ips],
            })
        if path in ("/buzz", "/buzz/"):
            self.send_response(302)
            self.send_header("Location", "/buzzer.html")
            self.end_headers()
            return
        return super().do_GET()

    def read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(length) or b"{}")

    def do_POST(self):
        global last_view
        path = self.path.split("?")[0]
        try:
            msg = self.read_json()
        except (ValueError, json.JSONDecodeError):
            return self.send_error(400)

        is_host = self.client_address[0] in LOCAL

        if path == "/api/quit":
            # Only the Mac running the game may quit it, not a phone on the Wi-Fi.
            if not is_host:
                return self.send_error(403, "Quit only works from the host computer")
            broadcast(json.dumps({"type": "quit"}))
            self.send_json({"ok": True})
            def stop():
                time.sleep(0.6)  # let the "quit" message reach the displays and phones
                SERVER.shutdown()
            threading.Thread(target=stop, daemon=True).start()
            return

        if path == "/api/buzz":
            with lock:
                # With phone buzzers off, only the host Mac (physical buttons) can buzz.
                allowed = buzz["phones"] or is_host
                won = allowed and buzz["team"] is None and msg.get("team") in (0, 1)
                if won:
                    buzz.update(team=msg["team"], name=str(msg.get("name") or "")[:40],
                                id=str(msg.get("id") or "")[:64], seq=buzz["seq"] + 1)
                state = buzz_state()
            if won:
                broadcast(state)
            return self.send_json({"won": won, "phonesOff": not allowed})

        if path != "/api/send":
            return self.send_error(404)
        # Other devices (TV, phones) only ever send check-ins. Everything else (board
        # updates, buzzer controls) must come from the host Mac, so nobody can fake it.
        if not is_host and msg.get("type") not in ("hello", "pong"):
            return self.send_error(403, "Only the host computer can control the game")
        if msg.get("type") in ("buzzReset", "phonesSet"):
            with lock:
                changed = True
                if msg["type"] == "buzzReset":
                    buzz.update(team=None, name=None, id=None, seq=buzz["seq"] + 1)
                else:
                    changed = buzz["phones"] != bool(msg.get("enabled"))
                    buzz["phones"] = bool(msg.get("enabled"))
                state = buzz_state()
            if changed:
                broadcast(state)
            self.send_response(204)
            self.end_headers()
            return
        data = json.dumps(msg)
        if msg.get("type") == "view":
            with lock:
                last_view = data
        broadcast(data)
        self.send_response(204)
        self.end_headers()

    def stream(self):
        """Server-sent events: push every relayed message to this window."""
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        q = queue.Queue()
        with lock:
            clients.add(q)
            first = last_view
        try:
            for chunk in (first, buzz_state()):
                if chunk:
                    self.wfile.write(f"data: {chunk}\n\n".encode())
            self.wfile.flush()
            while True:
                try:
                    chunk = f"data: {q.get(timeout=15)}\n\n"
                except queue.Empty:
                    chunk = ": keepalive\n\n"
                self.wfile.write(chunk.encode())
                self.wfile.flush()
        except OSError:
            pass  # window closed
        finally:
            with lock:
                clients.discard(q)


class Server(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        if isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
            return  # a browser closed or reloaded mid-download; harmless
        super().handle_error(request, client_address)


def main():
    try:
        server = Server(("0.0.0.0", PORT), Handler)
        global SERVER
        SERVER = server
    except OSError as e:
        print(f"Can't start on port {PORT}: {e}")
        print("Is the game already running in another Terminal window?")
        sys.exit(1)
    print("Holiday Family Face-Off server is running.\n")
    print(f"  Host console (this Mac):  http://localhost:{PORT}/host.html")
    print(f"  Display on this Mac:      http://localhost:{PORT}/display.html")
    for ip in lan_ips():
        print(f"  Display on another device on this Wi-Fi:  http://{ip}:{PORT}/display.html")
        print(f"  Phone buzzers:                            http://{ip}:{PORT}/buzz")
    print("\nPress Ctrl+C (or close this window) to stop.\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    server.server_close()
    print("Game server stopped. You can close this window.")


if __name__ == "__main__":
    main()
