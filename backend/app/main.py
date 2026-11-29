from __future__ import annotations

import os
from pathlib import Path
from typing import Annotated, Dict, List
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app.abuse_guard import RouteLimit, SlidingWindowLimiter, build_guard
from app.storage import SqliteSplitRepository, StoredSplit

SEED_SLUG = "zooba26"
# Visitor-created share links expire after a day; the store is capped so it can't grow unbounded.
SPLIT_TTL_SECONDS = int(os.environ.get("TABSPLIT_SPLIT_TTL_SECONDS", str(24 * 3600)))
MAX_STORED_SPLITS = int(os.environ.get("TABSPLIT_MAX_SPLITS", "5000"))

DB_PATH = Path(os.environ.get("TABSPLIT_DB_PATH", str(Path(__file__).resolve().parent.parent / "data" / "tabsplit.sqlite3")))
repo = SqliteSplitRepository(DB_PATH)

app = FastAPI(
    title="TabSplit Share & Settlement API",
    description="Persists shareable restaurant bill splits and InstaPay settlement status.",
    version="1.0.0",
)

# Guard first, CORS second: the last-added middleware is outermost, so CORS wraps the
# guard and its 429/413 replies stay readable in the browser.
app.middleware("http")(
    build_guard(
        max_body_bytes=64 * 1024,
        global_limit=SlidingWindowLimiter(limit=240, window_seconds=60),
        route_limits=(RouteLimit("POST", "/api/splits", SlidingWindowLimiter(limit=10, window_seconds=60)),),
    )
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ShareMemberBreakdown(BaseModel):
    member_id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=80)
    instapay_handle: str = Field(..., max_length=80)
    subtotal_piastres: int = Field(..., ge=0)
    service_piastres: int = Field(..., ge=0)
    vat_piastres: int = Field(..., ge=0)
    discount_piastres: int = Field(..., ge=0)
    total_piastres: int = Field(..., ge=0)
    assigned_items: List[Annotated[str, Field(max_length=120)]] = Field(..., max_length=60)


class CreateShareRequest(BaseModel):
    merchant_name: str = Field(..., min_length=1, max_length=120)
    receipt_date: str = Field(default="2026-11-29", max_length=40)
    currency: str = Field(default="EGP", max_length=8)
    payer_name: str = Field(..., min_length=1, max_length=80)
    payer_instapay: str = Field(..., min_length=3, max_length=80)
    service_charge_bps: int = Field(default=1200, ge=0, le=5000)
    vat_bps: int = Field(default=1400, ge=0, le=5000)
    total_piastres: int = Field(..., ge=0)
    members: List[ShareMemberBreakdown] = Field(..., min_length=1, max_length=30)


class TogglePaidRequest(BaseModel):
    member_id: str = Field(..., min_length=1, max_length=64)


def _serialize(stored: StoredSplit) -> Dict[str, object]:
    return {
        "slug": stored.slug,
        "merchant_name": stored.merchant_name,
        "currency": stored.currency,
        "total_piastres": stored.total_piastres,
        "created_at": stored.created_at,
        "paid_member_ids": stored.paid_member_ids,
        "details": stored.payload,
    }


def _seed_demo_split() -> None:
    if repo.get_split("zooba26") is not None:
        return
    repo.create_split(
        merchant_name="Zooba · Zamalek",
        currency="EGP",
        total_piastres=96912,
        custom_slug="zooba26",
        payload={
            "merchant_name": "Zooba · Zamalek",
            "receipt_date": "2026-11-28 · 21:15",
            "currency": "EGP",
            "payer_name": "Amr",
            "payer_instapay": "amrdoma@instapay",
            "service_charge_bps": 1200,
            "vat_bps": 1400,
            "total_piastres": 96912,
            "members": [
                {
                    "member_id": "m-amr",
                    "name": "Amr",
                    "instapay_handle": "amrdoma@instapay",
                    "subtotal_piastres": 26500,
                    "service_piastres": 3180,
                    "vat_piastres": 4155,
                    "discount_piastres": 0,
                    "total_piastres": 33835,
                    "assigned_items": ["Hawawshi Baladi", "1/3 Taameya Basket"],
                },
                {
                    "member_id": "m-salma",
                    "name": "Salma",
                    "instapay_handle": "salma.k@instapay",
                    "subtotal_piastres": 23500,
                    "service_piastres": 2820,
                    "vat_piastres": 3685,
                    "discount_piastres": 0,
                    "total_piastres": 30005,
                    "assigned_items": ["Koshari Bowl", "Hibiscus Iced Tea", "1/3 Taameya Basket"],
                },
                {
                    "member_id": "m-omar",
                    "name": "Omar",
                    "instapay_handle": "omar.f@instapay",
                    "subtotal_piastres": 25900,
                    "service_piastres": 3108,
                    "vat_piastres": 4064,
                    "discount_piastres": 0,
                    "total_piastres": 33072,
                    "assigned_items": ["Sujukille Sandwich", "Rice Pudding", "1/3 Taameya Basket"],
                },
            ],
        },
    )


@app.on_event("startup")
def _demo_reset() -> None:
    # Only the public demo opts in (TABSPLIT_DEMO_RESET=1 in its launcher): expire old visitor
    # links and re-create the seeded split so its "paid" ticks go back to the original state.
    # Importing the module (tests, tooling) never touches the database.
    if os.environ.get("TABSPLIT_DEMO_RESET") == "1":
        repo.purge(older_than_seconds=SPLIT_TTL_SECONDS, keep_slugs=frozenset({SEED_SLUG}), drop_slugs=frozenset({SEED_SLUG}))
    _seed_demo_split()


@app.get("/api/health")
def health() -> Dict[str, str]:
    return {"status": "ok", "service": "tabsplit-share-api"}


@app.post("/api/splits", status_code=201)
def create_split_link(req: CreateShareRequest) -> Dict[str, object]:
    if repo.count() >= MAX_STORED_SPLITS:
        # Evict the oldest visitor links rather than refusing new ones, so one client
        # filling the store can't lock everyone else out until the TTL passes.
        repo.evict_oldest(keep=MAX_STORED_SPLITS - 100, keep_slugs=frozenset({SEED_SLUG}))
    stored = repo.create_split(
        merchant_name=req.merchant_name,
        currency=req.currency,
        total_piastres=req.total_piastres,
        payload=req.model_dump(),
    )
    return _serialize(stored)


@app.get("/api/splits/{slug}")
def get_split_link(slug: str) -> Dict[str, object]:
    stored = repo.get_split(slug)
    if stored is None:
        raise HTTPException(status_code=404, detail="Shared split link not found.")
    return _serialize(stored)


@app.post("/api/splits/{slug}/toggle-paid")
def toggle_paid(slug: str, req: TogglePaidRequest) -> Dict[str, object]:
    try:
        stored = repo.toggle_member_paid(slug, req.member_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if stored is None:
        raise HTTPException(status_code=404, detail="Shared split link not found.")
    return _serialize(stored)
