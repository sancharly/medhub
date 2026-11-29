"""SR-031 AC 2 and AC 4 / TASK-247 (PRB-097, PRB-098, CR-009): the SPA carries one policy and one referrer policy.

Text-only checks of the two nginx files, `frontend/index.html` and the backend middleware; the started
stack is exercised by infra/smoke-test.sh and by the browser check recorded in TASK-247. Standard library
only.
"""

import base64
import hashlib
import re
import unittest

from test_compose_object_store import ROOT
from test_proxy_access_log import FRONTEND, PROXY, blocks

INDEX_HTML = (ROOT / "frontend" / "index.html").read_text()
MIDDLEWARE = (ROOT / "backend" / "app" / "core" / "security_middleware.py").read_text()

HSTS = 'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;'
NOSNIFF = "add_header X-Content-Type-Options nosniff always;"
FRAME = "add_header X-Frame-Options DENY always;"

# The three proxy locations that answer with the SPA policy: the document, the activation page and
# nginx's own over-limit refusal (human decision, 2026-11-28).
SPA_LOCATIONS = {
    "location /": r"location\s+/",
    "location ~* ^/activat": r"location\s+~\*\s+\^/activat",
}
UPLOAD_REFUSAL = r"location\s+@upload_too_large"


def strip_comments(text):
    """``text`` without `#` comments, so a commented-out directive is not counted."""
    return re.sub(r"(?m)#.*$", "", text)


def directive_values(text, name):
    """Values of every `add_header <name> "<value>" always;` in ``text``."""
    text = strip_comments(text)
    return re.findall(r'add_header\s+' + re.escape(name) + r'\s+"([^"]*)"\s+always;', text)


def one_location(text, pattern):
    found = blocks(text, pattern)
    assert len(found) == 1, f"expected exactly one block for {pattern}, found {len(found)}"
    return strip_comments(found[0])


def frontend_policy():
    values = directive_values(one_location(FRONTEND, r"location\s+/"), "Content-Security-Policy")
    assert len(values) == 1, "frontend/nginx.conf `location /` must set exactly one CSP"
    return values[0]


def backend_referrer_policy():
    m = re.search(r'"Referrer-Policy":\s*"([^"]+)"', MIDDLEWARE)
    assert m, "_SECURITY_HEADERS has no Referrer-Policy"
    return m.group(1)


def directives(policy):
    parts = [d.split() for d in (p.strip() for p in policy.split(";")) if d]
    names = [p[0] for p in parts]
    # Browsers use the first of a repeated directive, so a duplicate could hide a weaker one.
    assert len(names) == len(set(names)), f"a CSP directive appears twice: {names}"
    return {p[0]: p[1:] for p in parts}


def inline_script_hash():
    scripts = re.findall(r"<script>(.*?)</script>", INDEX_HTML, re.S)
    assert len(scripts) == 1, "frontend/index.html must have exactly one inline script"
    # Vite copies the inline script into dist/index.html unchanged (checked on the built file).
    return "'sha256-" + base64.b64encode(hashlib.sha256(scripts[0].encode()).digest()).decode() + "'"


class SpaContentSecurityPolicy(unittest.TestCase):
    def test_the_policy_is_identical_in_the_image_and_in_every_proxy_spa_location(self):
        policy = frontend_policy()
        for name, pattern in {**SPA_LOCATIONS, "location @upload_too_large": UPLOAD_REFUSAL}.items():
            with self.subTest(location=name):
                self.assertEqual(directive_values(one_location(PROXY, pattern), "Content-Security-Policy"), [policy])

    def test_the_viewer_directives_of_adr_0025_and_the_baseline_are_present(self):
        d = directives(frontend_policy())
        self.assertEqual(d["default-src"], ["'self'"])
        self.assertEqual(set(d["script-src"]), {"'self'", "'wasm-unsafe-eval'", inline_script_hash()})
        self.assertEqual(d["worker-src"], ["'self'"])
        self.assertEqual(d["connect-src"], ["'self'"])
        self.assertEqual(set(d["img-src"]), {"'self'", "data:", "blob:"})
        self.assertEqual(d["font-src"], ["'self'"])
        self.assertEqual(d["object-src"], ["'none'"])
        self.assertEqual(d["base-uri"], ["'self'"])
        self.assertEqual(d["form-action"], ["'self'"])
        self.assertEqual(d["frame-ancestors"], ["'none'"])
        # Emotion's <style> elements are blocked under 'self' alone (TASK-247 evidence): the one
        # permitted fallback, for styles only; a nonce is not available from static nginx.
        self.assertEqual(set(d["style-src"]), {"'self'", "'unsafe-inline'"})

    def test_scripts_may_not_be_inline_or_eval_and_no_source_is_remote_or_a_blob_worker(self):
        d = directives(frontend_policy())
        self.assertNotIn("'unsafe-inline'", d["script-src"])
        self.assertNotIn("'unsafe-eval'", d["script-src"])
        self.assertNotIn("blob:", d["worker-src"])
        for name, sources in d.items():
            for source in sources:
                self.assertNotRegex(source, r"^(https?:|\*)", f"{name} allows {source}")

    def test_the_theme_script_hash_is_the_hash_of_the_inline_script(self):
        """A theme-script edit without a policy update fails here."""
        self.assertIn(inline_script_hash(), directives(frontend_policy())["script-src"])

    def test_the_proxy_spa_locations_repeat_the_server_level_headers_and_hide_the_upstream_policy(self):
        for name, pattern in SPA_LOCATIONS.items():
            with self.subTest(location=name):
                body = one_location(PROXY, pattern)
                for line in (HSTS, NOSNIFF, FRAME):
                    self.assertIn(line, body)
                self.assertRegex(body, r"proxy_hide_header\s+Content-Security-Policy;")
                self.assertRegex(body, r"proxy_hide_header\s+Referrer-Policy;")

    def test_the_upload_refusal_repeats_the_server_level_headers(self):
        body = one_location(PROXY, UPLOAD_REFUSAL)
        for line in (HSTS, NOSNIFF, FRAME):
            self.assertIn(line, body)

    def test_the_api_location_adds_and_hides_no_policy(self):
        body = one_location(PROXY, r"location\s+/api/")
        for name in ("Content-Security-Policy", "Referrer-Policy"):
            self.assertNotIn(f"add_header {name}", body)
            self.assertNotIn(f"proxy_hide_header {name}", body)

    def test_the_server_level_headers_carry_no_policy(self):
        """A server-level add_header would reach /api/ and double the backend's own."""
        server_level = re.findall(r"(?m)^    (?:add_header|proxy_hide_header)\s+\S+", PROXY)
        for line in server_level:
            self.assertNotRegex(line, r"Content-Security-Policy|Referrer-Policy")


class SpaReferrerPolicy(unittest.TestCase):
    def test_the_spa_uses_the_value_the_backend_middleware_sets(self):
        """SR-031 AC 4 names this value; a change on one side without the other fails."""
        expected = [backend_referrer_policy()]
        self.assertEqual(expected, ["strict-origin-when-cross-origin"])
        self.assertEqual(directive_values(one_location(FRONTEND, r"location\s+/"), "Referrer-Policy"), expected)
        self.assertEqual(directive_values(one_location(PROXY, r"location\s+/"), "Referrer-Policy"), expected)

    def test_the_upload_refusal_uses_the_api_value(self):
        self.assertEqual(
            directive_values(one_location(PROXY, UPLOAD_REFUSAL), "Referrer-Policy"), [backend_referrer_policy()]
        )

    def test_the_activation_page_keeps_no_referrer(self):
        """SR-043 AC 4, TASK-206: the token is a path segment; stricter than SR-031 AC 4."""
        body = one_location(PROXY, SPA_LOCATIONS["location ~* ^/activat"])
        self.assertEqual(directive_values(body, "Referrer-Policy"), ["no-referrer"])


if __name__ == "__main__":
    unittest.main()
