from __future__ import annotations

import time
from pathlib import Path

from app.storage import SqliteSplitRepository


def _payload() -> dict:
    return {"merchant_name": "Test", "members": []}


def test_purge_expires_old_visitor_links_and_resets_seed(tmp_path: Path) -> None:
    repo = SqliteSplitRepository(tmp_path / "t.sqlite3")
    repo.create_split("Seed", "EGP", 100, _payload(), custom_slug="zooba26")  # type: ignore[arg-type]
    old = repo.create_split("Old", "EGP", 100, _payload())  # type: ignore[arg-type]
    fresh = repo.create_split("Fresh", "EGP", 100, _payload())  # type: ignore[arg-type]

    # Age the "old" link past the TTL.
    with repo._connect() as conn:  # noqa: SLF001 - test reaches into storage on purpose
        conn.execute("UPDATE shared_splits SET created_at = ? WHERE slug = ?", (int(time.time()) - 10_000, old.slug))

    removed = repo.purge(older_than_seconds=3600, keep_slugs=frozenset({"zooba26"}), drop_slugs=frozenset({"zooba26"}))

    assert removed == 2
    assert repo.get_split(old.slug) is None
    assert repo.get_split("zooba26") is None
    assert repo.get_split(fresh.slug) is not None


def test_evict_oldest_keeps_seed_and_newest(tmp_path: Path) -> None:
    repo = SqliteSplitRepository(tmp_path / "e.sqlite3")
    repo.create_split("Seed", "EGP", 1, _payload(), custom_slug="zooba26")  # type: ignore[arg-type]
    slugs = []
    for i in range(5):
        s = repo.create_split(f"S{i}", "EGP", 1, _payload())  # type: ignore[arg-type]
        with repo._connect() as conn:  # noqa: SLF001 - give each a distinct age
            conn.execute("UPDATE shared_splits SET created_at = ? WHERE slug = ?", (1000 + i, s.slug))
        slugs.append(s.slug)
    with repo._connect() as conn:  # noqa: SLF001 - make the seed the oldest of all
        conn.execute("UPDATE shared_splits SET created_at = 1 WHERE slug = 'zooba26'")

    assert repo.evict_oldest(keep=3, keep_slugs=frozenset({"zooba26"})) == 3
    assert repo.get_split("zooba26") is not None
    assert [repo.get_split(s) is not None for s in slugs] == [False, False, False, True, True]


def test_create_split_rejects_oversized_member_list() -> None:
    from fastapi.testclient import TestClient

    from app.main import app

    member = {
        "member_id": "m", "name": "A", "instapay_handle": "a@instapay", "subtotal_piastres": 1,
        "service_piastres": 0, "vat_piastres": 0, "discount_piastres": 0, "total_piastres": 1, "assigned_items": [],
    }
    body = {
        "merchant_name": "X", "payer_name": "P", "payer_instapay": "p@instapay", "total_piastres": 1,
        "members": [member] * 31,
    }
    assert TestClient(app).post("/api/splits", json=body).status_code == 422
