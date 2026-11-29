from __future__ import annotations

import json
import secrets
import sqlite3
import time
from dataclasses import dataclass
from pathlib import Path
from typing import List, Protocol, TypedDict


class StoredMemberDict(TypedDict):
    member_id: str
    name: str
    instapay_handle: str
    subtotal_piastres: int
    service_piastres: int
    vat_piastres: int
    discount_piastres: int
    total_piastres: int
    assigned_items: List[str]


class StoredSplitPayload(TypedDict):
    merchant_name: str
    receipt_date: str
    currency: str
    payer_name: str
    payer_instapay: str
    service_charge_bps: int
    vat_bps: int
    total_piastres: int
    members: List[StoredMemberDict]


@dataclass(frozen=True)
class StoredSplit:
    slug: str
    merchant_name: str
    currency: str
    total_piastres: int
    created_at: int
    payload: StoredSplitPayload
    paid_member_ids: List[str]


class SplitRepository(Protocol):
    def create_split(
        self,
        merchant_name: str,
        currency: str,
        total_piastres: int,
        payload: StoredSplitPayload,
        custom_slug: str | None = None,
    ) -> StoredSplit: ...

    def get_split(self, slug: str) -> StoredSplit | None: ...

    def toggle_member_paid(self, slug: str, member_id: str) -> StoredSplit | None: ...


class SqliteSplitRepository:
    def __init__(self, db_path: Path) -> None:
        self._db_path = db_path
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self._db_path), isolation_level=None)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS shared_splits (
                    slug TEXT PRIMARY KEY,
                    merchant_name TEXT NOT NULL,
                    currency TEXT NOT NULL,
                    total_piastres INTEGER NOT NULL,
                    created_at INTEGER NOT NULL,
                    payload_json TEXT NOT NULL,
                    paid_members_json TEXT NOT NULL
                )
                """
            )

    def create_split(
        self,
        merchant_name: str,
        currency: str,
        total_piastres: int,
        payload: StoredSplitPayload,
        custom_slug: str | None = None,
    ) -> StoredSplit:
        slug = custom_slug or secrets.token_urlsafe(6).replace("-", "").replace("_", "")[:8].lower()
        now = int(time.time())
        paid: List[str] = []
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            try:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO shared_splits
                    (slug, merchant_name, currency, total_piastres, created_at, payload_json, paid_members_json)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        slug,
                        merchant_name,
                        currency,
                        total_piastres,
                        now,
                        json.dumps(payload),
                        json.dumps(paid),
                    ),
                )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
        return StoredSplit(
            slug=slug,
            merchant_name=merchant_name,
            currency=currency,
            total_piastres=total_piastres,
            created_at=now,
            payload=payload,
            paid_member_ids=paid,
        )

    def purge(self, *, older_than_seconds: int, keep_slugs: frozenset[str] = frozenset(), drop_slugs: frozenset[str] = frozenset()) -> int:
        """Deletes splits older than the cutoff (except `keep_slugs`) plus every slug in `drop_slugs`.

        The public demo calls this at startup so visitor-created links expire and the seeded
        split can be re-created with no members marked paid.
        """
        cutoff = int(time.time()) - older_than_seconds
        with self._connect() as conn:
            keep = sorted(keep_slugs)
            drop = sorted(drop_slugs)
            keep_clause = f" AND slug NOT IN ({','.join('?' * len(keep))})" if keep else ""
            removed = conn.execute(f"DELETE FROM shared_splits WHERE created_at < ?{keep_clause}", (cutoff, *keep)).rowcount
            if drop:
                removed += conn.execute(f"DELETE FROM shared_splits WHERE slug IN ({','.join('?' * len(drop))})", drop).rowcount
            return removed

    def evict_oldest(self, *, keep: int, keep_slugs: frozenset[str] = frozenset()) -> int:
        """Deletes the oldest splits (never `keep_slugs`) until at most `keep` remain."""
        with self._connect() as conn:
            total = int(conn.execute("SELECT COUNT(*) FROM shared_splits").fetchone()[0])
            excess = total - keep
            if excess <= 0:
                return 0
            protected = sorted(keep_slugs)
            clause = f"WHERE slug NOT IN ({','.join('?' * len(protected))})" if protected else ""
            return conn.execute(
                f"DELETE FROM shared_splits WHERE slug IN (SELECT slug FROM shared_splits {clause} ORDER BY created_at ASC LIMIT ?)",
                (*protected, excess),
            ).rowcount

    def count(self) -> int:
        with self._connect() as conn:
            return int(conn.execute("SELECT COUNT(*) FROM shared_splits").fetchone()[0])

    def get_split(self, slug: str) -> StoredSplit | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM shared_splits WHERE slug = ?", (slug,)
            ).fetchone()
        if row is None:
            return None
        return StoredSplit(
            slug=str(row["slug"]),
            merchant_name=str(row["merchant_name"]),
            currency=str(row["currency"]),
            total_piastres=int(row["total_piastres"]),
            created_at=int(row["created_at"]),
            payload=json.loads(str(row["payload_json"])),
            paid_member_ids=list(json.loads(str(row["paid_members_json"]))),
        )

    def toggle_member_paid(self, slug: str, member_id: str) -> StoredSplit | None:
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            try:
                row = conn.execute(
                    "SELECT * FROM shared_splits WHERE slug = ?", (slug,)
                ).fetchone()
                if row is None:
                    conn.execute("ROLLBACK")
                    return None
                payload: StoredSplitPayload = json.loads(str(row["payload_json"]))
                valid_ids = {m["member_id"] for m in payload["members"]}
                if member_id not in valid_ids:
                    conn.execute("ROLLBACK")
                    raise ValueError(f"Unknown member_id '{member_id}' for split '{slug}'.")
                paid_set = set(json.loads(str(row["paid_members_json"])))
                if member_id in paid_set:
                    paid_set.remove(member_id)
                else:
                    paid_set.add(member_id)
                updated_paid = sorted(paid_set)
                conn.execute(
                    "UPDATE shared_splits SET paid_members_json = ? WHERE slug = ?",
                    (json.dumps(updated_paid), slug),
                )
                conn.execute("COMMIT")
                return StoredSplit(
                    slug=str(row["slug"]),
                    merchant_name=str(row["merchant_name"]),
                    currency=str(row["currency"]),
                    total_piastres=int(row["total_piastres"]),
                    created_at=int(row["created_at"]),
                    payload=payload,
                    paid_member_ids=updated_paid,
                )
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except sqlite3.OperationalError:
                    pass
                raise
