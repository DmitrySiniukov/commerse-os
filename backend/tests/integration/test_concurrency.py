import uuid
from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.api.errors import AppError
from app.core.database import SessionLocal
from app.modules.orders.models import Order
from app.modules.orders.schemas import OrderCreate, OrderItemCreate
from app.modules.orders.service import create_order


def test_concurrent_identical_creates_insert_one_order(client: TestClient) -> None:
    created = client.post(
        "/api/v1/products",
        json={
            "sku": "RACE-1",
            "name": "Race Lamp",
            "category": "Lighting",
            "price": "8.00",
            "stock_quantity": 5,
        },
    )
    assert created.status_code == 201
    product_id = uuid.UUID(created.json()["id"])
    key = uuid.uuid4()
    payload = OrderCreate(
        idempotency_key=key,
        customer_name="Race Customer",
        items=[OrderItemCreate(product_id=product_id, quantity=1)],
    )

    def submit() -> uuid.UUID:
        session = SessionLocal()
        try:
            order, _created = create_order(session, payload)
            return order.id
        except AppError:
            session.rollback()
            raise
        finally:
            session.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _index: submit(), range(2)))

    assert results[0] == results[1]
    session = SessionLocal()
    try:
        count = session.scalar(
            select(func.count()).select_from(Order).where(Order.idempotency_key == key)
        )
    finally:
        session.close()
    assert count == 1
