"""Redis needs a password and sits on a network of its own (SR-041 AC 7, TS-015, TASK-272, PRB-126).

Standard library only. The static checks read the raw Compose text; the rendered checks run
`docker compose config` with a throwaway env file and are skipped when `docker` is absent. The
started-stack checks (NOAUTH, no route from the proxy, the frontend and the database, no password
in the process arguments or the logs) are in `infra/smoke-test.sh` and `infra/log-secrets-check.sh`.
"""

import re
import shutil
import subprocess
import unittest

from test_compose_object_store import COMPOSE, GOOD, ROOT, compose_config
from test_compose_secrets import PYTHON_SERVICES, service_blocks

REDIS_CLIENTS = {"backend", "celery-worker", "celery-beat"}
PASSWORD = GOOD["REDIS_PASSWORD"]


class RedisStaticDefinition(unittest.TestCase):
    def test_the_password_has_a_guard_and_no_default_anywhere(self):
        text = COMPOSE.read_text()
        self.assertIn("${REDIS_PASSWORD:?REDIS_PASSWORD must be set}", text)
        self.assertNotRegex(text, r"\$\{REDIS_PASSWORD:?-")
        self.assertNotRegex(text, r"\$\{REDIS_URL")

    def test_no_redis_url_default_remains_and_every_python_service_builds_it(self):
        """The URL is built from the guarded password in each service that reads the setting."""
        for service in PYTHON_SERVICES:
            self.assertRegex(
                service_blocks()[service],
                r"(?m)^      REDIS_URL: redis://:\$\{REDIS_PASSWORD:\?REDIS_PASSWORD must be set\}@redis:6379/0$",
                service,
            )
        self.assertNotIn("redis://redis:6379", COMPOSE.read_text())

    def test_the_server_command_line_holds_no_password(self):
        """The password reaches Redis through a file the container writes, not an argument."""
        block = service_blocks()["redis"]
        self.assertNotRegex(block, r"--requirepass|-a\s|--pass|\bAUTH\b")
        self.assertRegex(block, r"(?m)^    tmpfs:\n      - /run/redis-auth:")
        self.assertIn("umask 077", block)
        self.assertIn("/run/redis-auth/redis.conf", block)

    def test_the_entrypoint_refuses_an_unsafe_or_short_password_before_writing_the_file(self):
        block = service_blocks()["redis"]
        guard = block.index("*[!0-9A-Za-z_-]*)")
        self.assertLess(guard, block.index("redis.conf"))
        self.assertIn("exit 1", block)
        self.assertRegex(block, r"-ge 32 \]")
        self.assertNotRegex(block, r"echo[^\n]*REDISCLI_AUTH")  # a refusal never prints the value

    def test_the_health_check_uses_rediscli_auth_not_an_argument(self):
        block = service_blocks()["redis"]
        self.assertRegex(
            block, r"(?m)^      REDISCLI_AUTH: \$\{REDIS_PASSWORD:\?REDIS_PASSWORD must be set\}$"
        )
        health = re.search(r"(?m)^    healthcheck:\n((?:      .*\n)+)", block).group(1)
        self.assertIn("redis-cli ping", health)
        self.assertNotRegex(health, r"-a\s|REDIS_PASSWORD")

    def test_session_store_is_internal_and_redis_leaves_the_shared_network(self):
        text = COMPOSE.read_text()
        self.assertRegex(text, r"(?m)^  session-store:\n    driver: bridge\n    internal: true$")
        redis = service_blocks()["redis"]
        networks = re.search(r"(?m)^    networks:\n((?:      - .*\n)+)", redis).group(1)
        self.assertEqual(re.findall(r"- (\S+)", networks), ["session-store"])


@unittest.skipUnless(shutil.which("docker"), "docker is not installed")
class RedisRendered(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env_existed = (ROOT / "infra" / ".env").exists()
        if not cls.env_existed:
            (ROOT / "infra" / ".env").write_text("")
        result, cls.config = compose_config(GOOD)
        if cls.config is None:
            raise AssertionError(result.stderr)

    @classmethod
    def tearDownClass(cls):
        if not cls.env_existed:
            (ROOT / "infra" / ".env").unlink()

    def test_redis_joins_only_session_store(self):
        self.assertEqual(set(self.config["services"]["redis"]["networks"]), {"session-store"})

    def test_session_store_is_internal_and_joined_by_exactly_redis_and_its_three_clients(self):
        self.assertIs(self.config["networks"]["session-store"]["internal"], True)
        members = {
            name
            for name, svc in self.config["services"].items()
            if "session-store" in svc.get("networks", {})
        }
        self.assertEqual(members, {"redis"} | REDIS_CLIENTS)

    def test_no_other_service_can_resolve_redis(self):
        """db-migrate reads the setting but does not connect; the proxy, frontend and database
        are on `medhub`, which Redis has left."""
        for name in ("reverse-proxy", "frontend", "postgres", "db-migrate", "object-store"):
            self.assertNotIn(
                "session-store", self.config["services"][name].get("networks", {}), name
            )

    def test_the_server_arguments_hold_no_password_and_the_url_is_built(self):
        svc = self.config["services"]["redis"]
        arguments = " ".join((svc.get("entrypoint") or []) + (svc.get("command") or []))
        self.assertNotIn(PASSWORD, arguments)
        self.assertNotIn("--requirepass", arguments)
        self.assertIn("REDISCLI_AUTH", arguments)  # read from the environment inside the shell
        self.assertIn("redis-server /run/redis-auth/redis.conf", arguments)
        self.assertEqual(svc["environment"]["REDISCLI_AUTH"], PASSWORD)
        health = " ".join(svc["healthcheck"]["test"])
        self.assertNotIn(PASSWORD, health)
        for name in REDIS_CLIENTS | {"db-migrate"}:
            self.assertEqual(
                self.config["services"][name]["environment"]["REDIS_URL"],
                f"redis://:{PASSWORD}@redis:6379/0",
                name,
            )

    def test_the_clients_wait_for_redis_to_answer(self):
        for name in REDIS_CLIENTS:
            dep = self.config["services"][name]["depends_on"]["redis"]
            self.assertEqual(dep["condition"], "service_healthy", name)

    def test_unset_or_empty_password_stops_compose_naming_it(self):
        for env in (
            {k: v for k, v in GOOD.items() if k != "REDIS_PASSWORD"},
            {**GOOD, "REDIS_PASSWORD": ""},
        ):
            result, _ = compose_config(env)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("REDIS_PASSWORD must be set", result.stderr)


def image_available(image: str) -> bool:
    return (
        subprocess.run(["docker", "image", "inspect", image], capture_output=True).returncode == 0
    )


@unittest.skipUnless(shutil.which("docker"), "docker is not installed")
class RedisEntrypointRefusal(unittest.TestCase):
    """The rendered entrypoint run in the pinned image: a refused value exits 1, names
    REDIS_PASSWORD and is not in the output (Redis would print an unquoted line to its log)."""

    @classmethod
    def setUpClass(cls):
        cls.env_existed = (ROOT / "infra" / ".env").exists()
        if not cls.env_existed:
            (ROOT / "infra" / ".env").write_text("")
        result, config = compose_config(GOOD)
        if config is None:
            raise AssertionError(result.stderr)
        svc = config["services"]["redis"]
        cls.image = svc["image"]
        # `docker compose config` shows `$$` for a literal `$`; the container sees one `$`.
        cls.script = svc["entrypoint"][2].replace("$$", "$")
        if not image_available(cls.image):
            raise unittest.SkipTest("the pinned redis image is not available locally")

    @classmethod
    def tearDownClass(cls):
        if not cls.env_existed:
            (ROOT / "infra" / ".env").unlink()

    def run_entrypoint(self, password):
        return subprocess.run(
            [
                "docker",
                "run",
                "--rm",
                "--pull",
                "never",
                "-e",
                f"REDISCLI_AUTH={password}",
                "--entrypoint",
                "sh",
                self.image,
                "-c",
                self.script,
            ],
            capture_output=True,
            text=True,
            timeout=60,
        )

    def test_values_the_server_or_the_url_cannot_take_are_refused_without_printing_them(self):
        for value in (
            "abc def SECRETMARK" + "x" * 20,
            'a"bSECRETMARK' + "x" * 20,
            "a/b#c?d%eSECRETMARK" + "x" * 20,
            "SECRETMARK" + "x" * 5,
        ):
            result = self.run_entrypoint(value)
            self.assertEqual(result.returncode, 1, value)
            output = result.stdout + result.stderr
            self.assertIn("REDIS_PASSWORD", output)
            self.assertNotIn("SECRETMARK", output)
            self.assertNotIn("FATAL CONFIG FILE ERROR", output)


class RedisTemplateAndScripts(unittest.TestCase):
    def test_the_template_names_the_secret_with_no_value_and_no_url_default(self):
        text = (ROOT / "infra" / ".env.example").read_text()
        self.assertRegex(text, r"(?m)^REDIS_PASSWORD=$")
        self.assertNotRegex(text, r"(?m)^REDIS_URL=")
        self.assertIn("openssl rand -hex 32", text)
        self.assertIn("letters, digits, - and _", text)

    def test_the_operations_scripts_and_guide_authenticate_without_a_password_argument(self):
        for path in ("infra/DEPLOY.md", "infra/smoke-test.sh", "infra/log-secrets-check.sh"):
            text = (ROOT / path).read_text()
            for line in text.splitlines():
                if "redis-cli" in line:
                    self.assertNotRegex(
                        line, r"redis-cli\s+(?:\S+\s+)*-a\b|--pass", f"{path}: {line}"
                    )


if __name__ == "__main__":
    unittest.main()
