"""The stack the `e2e` CI job starts (TASK-255): the names `run-ci.sh` writes satisfy every Compose guard,
the CI-only overrides render, and the script runs the groups the records describe.

Reads the `echo "NAME=` lines of `generate_env` in `frontend/tests/e2e/run-ci.sh`, renders the Compose
file with exactly those names and throwaway values, as the script's own file arguments do. Rendering is
skipped when `docker` is absent.
"""

import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from test_compose_object_store import COMPOSE, GOOD, ROOT

SCRIPT = ROOT / "frontend" / "tests" / "e2e" / "run-ci.sh"
WORKFLOW = ROOT / ".github" / "workflows" / "ci.yml"
OVERRIDE = ROOT / "infra" / "compose.ci-e2e.yml"
VERIFY = ROOT / "infra" / "compose.ci-e2e-verify.yml"
DIRS = {"E2E_MAIL_DIR": "/tmp/mail", "E2E_CERTS_DIR": "/tmp/certs"}
FIVE_SPECS = "auth.pw.ts profile.pw.ts appointments.pw.ts clinical.pw.ts responsive.pw.ts"


def script_text() -> str:
    return SCRIPT.read_text()


def env_names() -> list[str]:
    text = script_text()
    start = text.index("generate_env() {")
    return re.findall(r'echo "([A-Z][A-Z0-9_]*)=', text[start : text.index("\n}\n", start)])


def render(names: list[str], files: list[Path], shell: dict | None = None):
    with tempfile.TemporaryDirectory() as tmp:
        env_file = Path(tmp) / "stack.env"
        env_file.write_text("".join(f"{n}={GOOD.get(n, 'throwaway-value')}\n" for n in names))
        env = {k: v for k, v in os.environ.items() if k not in GOOD}
        env.update(shell or {})
        arguments = [a for f in files for a in ("-f", str(f))]
        return subprocess.run(
            ["docker", "compose", "-p", "ci-e2e-check", *arguments, "--env-file", str(env_file),
             "config", "--format", "json"],
            capture_output=True, text=True, cwd=tmp, env=env,
        )


@unittest.skipUnless(shutil.which("docker"), "docker is not installed")
class E2eStackRenders(unittest.TestCase):
    def test_the_script_writes_the_guarded_names_and_the_mail_settings(self):
        names = env_names()
        for required in ("POSTGRES_PASSWORD", "DATABASE_OWNER_URL", "DATABASE_URL", "REDIS_PASSWORD",
                         "AT_REST_ENCRYPTION_KEY", "AT_REST_ENCRYPTION_KEY_ID", "CLINIC_TIME_ZONE",
                         "OBJECT_STORE_SSE_KEY", "OBJECT_STORE_ACCESS_KEY", "OBJECT_STORE_SECRET_KEY",
                         "SMTP_HOST", "SMTP_PORT", "SMTP_USE_TLS", "SMTP_USE_SSL", "SMTP_PASSWORD"):
            self.assertIn(required, names)

    def test_compose_renders_the_whole_stack_and_the_mail_sink(self):
        result = render(env_names(), [COMPOSE, OVERRIDE], DIRS)
        self.assertEqual(result.returncode, 0, result.stderr)
        services = json.loads(result.stdout)["services"]
        self.assertTrue({"backend", "celery-worker", "frontend", "reverse-proxy", "mail-sink"} <= set(services))
        self.assertEqual(services["mail-sink"]["entrypoint"], ["python", "/mail-sink.py"])

    def test_the_proxy_takes_the_certificate_made_for_the_run_not_infra_certs(self):
        result = render(env_names(), [COMPOSE, OVERRIDE], DIRS)
        self.assertEqual(result.returncode, 0, result.stderr)
        mounts = json.loads(result.stdout)["services"]["reverse-proxy"]["volumes"]
        certs = [m for m in mounts if m["target"] == "/etc/nginx/certs"]
        self.assertEqual([m["source"] for m in certs], ["/tmp/certs"])
        self.assertNotIn(str(ROOT / "infra" / "certs"), [m["source"] for m in mounts])

    def test_the_certificate_directory_is_required(self):
        result = render(env_names(), [COMPOSE, OVERRIDE], {"E2E_MAIL_DIR": "/tmp/mail"})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("E2E_CERTS_DIR must name", result.stderr)

    def test_the_verify_override_serves_the_verify_build(self):
        result = render(env_names(), [COMPOSE, OVERRIDE, VERIFY],
                        {**DIRS, "E2E_VERIFY_DIST": "/tmp/verify"})
        self.assertEqual(result.returncode, 0, result.stderr)
        mounts = json.loads(result.stdout)["services"]["frontend"]["volumes"]
        self.assertIn(("/tmp/verify", "/usr/share/nginx/html"), [(m["source"], m["target"]) for m in mounts])

    def test_a_missing_guarded_name_would_stop_the_job(self):
        result = render([n for n in env_names() if n != "POSTGRES_PASSWORD"], [COMPOSE, OVERRIDE],
                        DIRS)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("POSTGRES_PASSWORD must be set", result.stderr)

    def test_the_mail_directory_is_required(self):
        result = render(env_names(), [COMPOSE, OVERRIDE], {"E2E_CERTS_DIR": "/tmp/certs"})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("E2E_MAIL_DIR must name", result.stderr)


class E2eRunScript(unittest.TestCase):
    def test_the_two_keys_differ_and_are_generated_for_the_run(self):
        text = script_text()
        self.assertIn("field_key=$(openssl rand -base64 32 | tr '+/' '-_')", text)
        self.assertIn("sse_key=$(openssl rand -base64 32)", text)
        self.assertIn('echo "AT_REST_ENCRYPTION_KEY=$field_key"', text)
        self.assertIn('echo "OBJECT_STORE_SSE_KEY=$sse_key"', text)
        self.assertIn('echo "CLINIC_TIME_ZONE=Europe/Madrid"', text)

    def test_prb113_runs_after_the_engines_on_one_worker_with_the_five_files_named(self):
        text = script_text()
        engines = text.index('playwright workflow "${WORKFLOW_SPECS[@]}"')
        prb113 = text.index('playwright prb113 "${WORKFLOW_SPECS[@]}" --project prb113 --workers 1')
        self.assertLess(engines, prb113)
        self.assertIn(f"WORKFLOW_SPECS=({FIVE_SPECS})", text)

    def test_the_150_slice_cases_run_on_the_production_build_from_generated_images(self):
        text = script_text()
        production = text[text.index("  production)") : text.index("  verify)")]
        self.assertIn("make_ct150", production)
        self.assertIn("viewer_data reference series20 ct150", production)
        self.assertIn("series.pw.ts --grep 'ct150|multiframe'", production)
        self.assertIn("generate.py\" series \"$WORK/ct150\" 150 512 --multiframe", text)
        # the verify build runs the 20-slice case only
        self.assertEqual(text.count("--grep-invert 'ct150|multiframe'"), 1)

    def test_the_channel_projects_exist_only_when_the_script_asks_for_them(self):
        self.assertIn("export E2E_CHANNELS=1", script_text())
        config = (ROOT / "frontend" / "tests" / "e2e" / "playwright.config.ts").read_text()
        self.assertIn('process.env.E2E_CHANNELS === "1" ? channelProjects : []', config)
        self.assertLess(config.index("channelProjects : []"), config.index('name: "prb113"'))

    def test_the_script_makes_its_own_certificate_and_never_touches_infra_certs(self):
        text = script_text()
        self.assertIn("make_certificate", text[text.index("start_stack() {") :])
        self.assertIn('-keyout "$E2E_CERTS_DIR/server.key" -out "$E2E_CERTS_DIR/server.crt"', text)
        code = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
        self.assertNotIn("infra/certs", code)

    def test_firefox_gets_software_webgl_from_one_preference_file(self):
        e2e = ROOT / "frontend" / "tests" / "e2e"
        prefs = json.loads((e2e / "firefox-prefs.json").read_text())
        self.assertIs(prefs["webgl.force-enabled"], True)
        self.assertIs(prefs["webgl.enable-webgl2"], True)
        for name in ("playwright.config.ts", "browser-versions.mjs"):
            self.assertIn("firefox-prefs.json", (e2e / name).read_text())

    def test_only_the_two_prb124_cases_are_skipped_and_only_on_webkit_for_linux(self):
        spec = (ROOT / "frontend" / "tests" / "e2e" / "reference.pw.ts").read_text()
        self.assertIn('const PRB124_CASES = ["s757-narrow-declared-sv1", "s757-narrow-nowindow-sv1"];', spec)
        self.assertEqual(spec.count("test.skip("), 1)
        self.assertRegex(
            spec,
            r'PRB124_CASES\.includes\(reference\.id\) &&\s+browserName === "webkit" &&\s+process\.platform === "linux"',
        )
        for other in ("series", "controls", "csp", "purge", "clinical", "responsive"):
            self.assertNotIn("PRB-124", (ROOT / "frontend" / "tests" / "e2e" / f"{other}.pw.ts").read_text())

    def test_firefox_gets_a_software_gl_and_a_display_on_linux(self):
        text = script_text()
        self.assertIn("xvfb-run -a", text)
        self.assertIn("export E2E_FIREFOX_HEADED=1", text)
        self.assertIn("LIBGL_ALWAYS_SOFTWARE=1", text)
        workflow = WORKFLOW.read_text()
        job = workflow[workflow.index("\n  e2e:\n") : workflow.index("\n  # ── Image pin check")]
        self.assertRegex(job, r"apt-get install .*xvfb.*libgl1-mesa-dri.*libegl1")
        config = (ROOT / "frontend" / "tests" / "e2e" / "playwright.config.ts").read_text()
        self.assertIn('headless: process.env.E2E_FIREFOX_HEADED !== "1"', config)

    def test_the_stack_logs_are_written_on_every_exit_of_a_group(self):
        self.assertIn("trap write_logs EXIT", script_text())

    def test_the_job_runs_the_three_groups_and_uploads_the_report(self):
        text = WORKFLOW.read_text()
        job = text[text.index("\n  e2e:\n") : text.index("\n  # ── Image pin check")]
        for group in ("production", "verify", "purge"):
            self.assertIn(f"frontend/tests/e2e/run-ci.sh {group}", job)
        self.assertIn("actions/upload-artifact@", job)
        self.assertIn("if: ${{ always() }}", job)
        self.assertIn("path: ${{ runner.temp }}/medhub-e2e/out", job)  # the folder without the accounts


if __name__ == "__main__":
    unittest.main()
