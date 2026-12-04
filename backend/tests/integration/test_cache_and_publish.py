import time
import uuid
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.core.cache import DASHBOARD_SUMMARY_KEY, cache_delete
from app.modules.orders.publishing import publish_order_task


def test_publish_to_closed_broker_is_bounded() -> None:
    started = time.perf_counter()
    outcome = publish_order_task(uuid.uuid4(), 1)
    elapsed = time.perf_counter() - started
    assert elapsed < 8.5
    assert outcome.status in {"failed", "uncertain"}
    assert outcome.detail
    assert "Traceback" not in outcome.detail


def test_dashboard_uses_cache_and_survives_redis_loss(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = client.get("/api/v1/dashboard/summary")
    assert first.status_code == 200
    body = first.json()
    assert "confirmed_order_value_30d" in body
    second = client.get("/api/v1/dashboard/summary")
    assert second.status_code == 200
    assert second.json()["active_product_count"] == body["active_product_count"]

    created = client.post(
        "/api/v1/products",
        json={
            "sku": "CACHE-1",
            "name": "Cache",
            "category": "Lighting",
            "price": "1.00",
            "stock_quantity": 1,
        },
    )
    assert created.status_code == 201
    monkeypatch.setattr(
        "app.core.cache.get_settings",
        lambda: SimpleNamespace(redis_url="redis://127.0.0.1:1/0", dashboard_cache_ttl_seconds=30),
    )
    still = client.get("/api/v1/dashboard/summary")
    assert still.status_code == 200
    adjusted = client.post(
        f"/api/v1/products/{created.json()['id']}/inventory-adjustments",
        json={"quantity_delta": 1, "reason": "received"},
    )
    assert adjusted.status_code == 200
    cache_delete(DASHBOARD_SUMMARY_KEY)
