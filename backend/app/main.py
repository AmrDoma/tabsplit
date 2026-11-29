from __future__ import annotations

import os
from pathlib import Path
from typing import Dict, List
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app.storage import SqliteSplitRepository, StoredSplit

DB_PATH = Path(os.environ.get("TABSPLIT_DB_PATH", str(Path(__file__).resolve().parent.parent / "data" / "tabsplit.sqlite3")))
repo = SqliteSplitRepository(DB_PATH)

app = FastAPI(
    title="TabSplit Share & Settlement API",
    description="Persists shareable restaurant bill splits and InstaPay settlement status.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ShareMemberBreakdown(BaseModel):
    member_id: str
    name: str
    instapay_handle: str
    subtotal_piastres: int
    service_piastres: int
    vat_piastres: int
    discount_piastres: int
    total_piastres: int
    assigned_items: List[str]


class CreateShareRequest(BaseModel):
    merchant_name: str = Field(..., min_length=1, max_length=120)
    receipt_date: str = Field(default="2026-11-29", max_length=40)
    currency: str = Field(default="EGP", max_length=8)
    payer_name: str = Field(..., min_length=1, max_length=80)
    payer_instapay: str = Field(..., min_length=3, max_length=80)
    service_charge_bps: int = Field(default=1200, ge=0, le=5000)
    vat_bps: int = Field(default=1400, ge=0, le=5000)
    total_piastres: int = Field(..., ge=0)
    members: List[ShareMemberBreakdown]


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


_seed_demo_split()


@app.get("/api/health")
def health() -> Dict[str, str]:
    return {"status": "ok", "service": "tabsplit-share-api"}


@app.post("/api/splits", status_code=201)
def create_split_link(req: CreateShareRequest) -> Dict[str, object]:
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
