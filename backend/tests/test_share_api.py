from __future__ import annotations

from pathlib import Path
from fastapi.testclient import TestClient

import app.main as main_mod
from app.storage import SqliteSplitRepository


def test_create_fetch_and_toggle_paid_split(tmp_path: Path) -> None:
    main_mod.repo = SqliteSplitRepository(tmp_path / "test_splits.db")
    client = TestClient(main_mod.app)

    create_res = client.post(
        "/api/splits",
        json={
            "merchant_name": "Espresso Lab · Maadi",
            "receipt_date": "2026-11-29",
            "currency": "EGP",
            "payer_name": "Amr",
            "payer_instapay": "amrdoma@instapay",
            "service_charge_bps": 1200,
            "vat_bps": 1400,
            "total_piastres": 42000,
            "members": [
                {
                    "member_id": "m1",
                    "name": "Amr",
                    "instapay_handle": "amrdoma@instapay",
                    "subtotal_piastres": 16000,
                    "service_piastres": 1920,
                    "vat_piastres": 2509,
                    "discount_piastres": 0,
                    "total_piastres": 20429,
                    "assigned_items": ["Spanish Latte"],
                },
                {
                    "member_id": "m2",
                    "name": "Nadine",
                    "instapay_handle": "nadine@instapay",
                    "subtotal_piastres": 16890,
                    "service_piastres": 2027,
                    "vat_piastres": 2654,
                    "discount_piastres": 0,
                    "total_piastres": 21571,
                    "assigned_items": ["Pistachio Croissant"],
                },
            ],
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    slug = created["slug"]
    assert created["paid_member_ids"] == []

    toggle_res = client.post(f"/api/splits/{slug}/toggle-paid", json={"member_id": "m2"})
    assert toggle_res.status_code == 200
    assert toggle_res.json()["paid_member_ids"] == ["m2"]

    get_res = client.get(f"/api/splits/{slug}")
    assert get_res.status_code == 200
    assert get_res.json()["merchant_name"] == "Espresso Lab · Maadi"
