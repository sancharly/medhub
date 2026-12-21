"""The sign-in limit check of infra/smoke-test.sh is opt-in and removes only its own counters.

Section 16 writes audit rows and limits two client addresses, so it must not run when an operator
follows infra/DEPLOY.md and runs the smoke test on a production stack (TASK-274 QA round 2). This
reads the script and the guide; it does not start a stack. Standard library only.
"""

import re
import unittest

from test_compose_object_store import ROOT

SMOKE = (ROOT / "infra" / "smoke-test.sh").read_text()
DEPLOY = (ROOT / "infra" / "DEPLOY.md").read_text()


def section_16() -> str:
    start = SMOKE.index("# ── 16. Failed sign-ins per client address")
    return SMOKE[start : SMOKE.index("# ── Summary ──", start)]


class SignInLimitCheckIsOptIn(unittest.TestCase):
    def test_the_section_is_skipped_unless_the_flag_is_set(self):
        body = section_16()
        self.assertRegex(body, r'if \[ "\$\{SMOKE_LOGIN_LIMIT:-\}" != "1" \]; then\n\s+echo "  \[SKIP\]')
        # nothing that logs in or writes to Redis comes before that guard
        guard = body.index("SMOKE_LOGIN_LIMIT")
        self.assertNotIn("auth/login", body[:guard])
        self.assertNotIn("r.delete", body[:guard])

    def test_no_counter_is_removed_by_pattern(self):
        body = section_16()
        self.assertNotRegex(body, r"scan_iter\([^)]*\)\s*:?\s*\n\s*r\.delete|list\(r\.scan_iter")
        deletes = re.findall(r"r\.delete\(([^)]*)\)", body)
        self.assertEqual(len(deletes), 1)
        self.assertIn('"rate:login_failed:" + address', deletes[0])
        self.assertIn('"rate:login_refused:" + address', deletes[0])

    def test_the_guide_says_never_on_production(self):
        row = next(line for line in DEPLOY.splitlines() if "bash infra/smoke-test.sh` | every check" in line)
        self.assertIn("SMOKE_LOGIN_LIMIT=1", row)
        self.assertIn("never set it on a production stack", row)


if __name__ == "__main__":
    unittest.main()
