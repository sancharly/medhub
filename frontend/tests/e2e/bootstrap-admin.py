"""Creates the first system administrator of a started stack with the host command of TASK-115, for
the end-to-end run (TASK-111). The command reads its answers from a terminal, so this script runs
it on a pseudo-terminal and types them. The password is generated for the run (it is typed to the
command, never put in an argument or an environment variable) and written, with the address, to
T246_DIR/creds.json (0600, outside the repository). The specs sign in with it and create every
other account through the API.

    T246_DIR=<dir> python bootstrap-admin.py -- \
        docker compose run --rm backend python -m app.identity.bootstrap_sysadmin

Everything after `--` is the command (it needs a terminal: no `-T`). Exit code 0 when the account
was created."""

import json
import os
import pty
import secrets
import select
import subprocess
import sys
import time
from pathlib import Path

OUT = Path(os.environ["T246_DIR"])
if "--" not in sys.argv:
    sys.exit(__doc__)
COMMAND = sys.argv[sys.argv.index("--") + 1 :]

run = secrets.token_hex(4)
email = f"first-admin-{run}@e2e.example.com"
password = "Pw1!" + secrets.token_hex(12)
answers = [
    ("First name:", "First"),
    ("Surname:", "Administrator"),
    ("E-mail address:", email),
    ("Password:", password),
    ("Repeat the password:", password),
]

master, slave = pty.openpty()
process = subprocess.Popen(
    COMMAND, stdin=slave, stdout=slave, stderr=slave, start_new_session=True
)
os.close(slave)
seen = ""
step = 0
deadline = time.time() + 300
while process.poll() is None and time.time() < deadline:
    if select.select([master], [], [], 0.5)[0]:
        try:
            data = os.read(master, 4096)
        except OSError:
            break
        if not data:
            break
        seen += data.decode(errors="ignore")
        if step < len(answers) and answers[step][0] in seen:
            os.write(master, (answers[step][1] + "\n").encode())
            seen = ""
            step += 1
exit_code = process.wait(timeout=30)
tail = seen
try:
    while select.select([master], [], [], 0.2)[0]:
        data = os.read(master, 4096)
        if not data:
            break
        tail += data.decode(errors="ignore")
except OSError:
    pass
lines = tail.replace(password, "<password>").strip().splitlines()
print(lines[-1] if lines else "")
if exit_code == 0:
    OUT.mkdir(parents=True, exist_ok=True)
    creds = OUT / "creds.json"
    fd = os.open(creds, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as handle:
        handle.write(json.dumps({"sysadmin": email, "password": password}))
    creds.chmod(0o600)
sys.exit(exit_code)
