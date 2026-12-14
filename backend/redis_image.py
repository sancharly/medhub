"""The one Redis image every test that starts a Redis container uses.

The tests that run against a real Redis (the session cap races, the integration flows) start the
image the ``redis`` service of ``infra/docker-compose.yml`` names, read at run time, so their
evidence applies to the deployed version. It lives beside ``postgres_image.py`` for the same
reason (the DICOM module tests have their own ``tests`` package) and is not copied into the image.
"""

import re
from pathlib import Path

_COMPOSE = Path(__file__).resolve().parents[1] / "infra" / "docker-compose.yml"


def pinned_redis_image() -> str:
    match = re.search(r"^\s+image:\s+(redis:\S+)\s*$", _COMPOSE.read_text(), re.MULTILINE)
    assert match, "no redis image in infra/docker-compose.yml"
    return match.group(1)
