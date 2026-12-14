"""A mail sink for the end-to-end run (TASK-111): accepts every message on a plain SMTP port and
writes each one, unread and unsent, as a file `<nanoseconds>.eml` in MAIL_DIR. The specs read the
activation link of an account from there (`seed.ts`). Dev tooling for a throwaway stack; the
standard library only.

    MAIL_DIR=/mail SINK_PORT=1025 python mail-sink.py

The stack's worker must point at it with SMTP_HOST=<this host>, SMTP_PORT=<SINK_PORT>,
SMTP_USE_TLS=false."""

import os
import socketserver
import time

MAIL_DIR = os.environ.get("MAIL_DIR", "/mail")
PORT = int(os.environ.get("SINK_PORT", "1025"))


class Handler(socketserver.StreamRequestHandler):
    def reply(self, line: str) -> None:
        self.wfile.write(line.encode() + b"\r\n")
        self.wfile.flush()

    def handle(self) -> None:
        self.reply("220 mail-sink ESMTP")
        message: list[bytes] | None = None
        for raw in self.rfile:
            if message is not None:
                if raw.rstrip(b"\r\n") == b".":
                    path = os.path.join(MAIL_DIR, f"{time.time_ns()}.eml")
                    with open(path + ".part", "wb") as out:
                        out.write(b"".join(message))
                    os.replace(path + ".part", path)
                    message = None
                    self.reply("250 queued")
                else:
                    message.append(raw[1:] if raw.startswith(b"..") else raw)
                continue
            command = raw.decode(errors="ignore").strip().upper()
            if command.startswith(("EHLO", "HELO")):
                self.reply("250 mail-sink")
            elif command.startswith("DATA"):
                message = []
                self.reply("354 end with a line holding a dot")
            elif command.startswith("QUIT"):
                self.reply("221 bye")
                return
            else:
                self.reply("250 ok")


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    os.makedirs(MAIL_DIR, exist_ok=True)
    Server(("0.0.0.0", PORT), Handler).serve_forever()
