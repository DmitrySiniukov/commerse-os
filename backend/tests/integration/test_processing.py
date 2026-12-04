import uuid
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal

from sqlalchemy import func, select

from app.core.database import SessionLocal
from app.modules.inventory.models import InventoryMovement
from app.modules.orders.models import Order, OrderEvent, OrderItem, OrderStatus
from app.modules.orders.processing import apply_outcome, claim_attempt, record_exhausted_failure
from app.modules.products.models import Product


def _seed(stock_a: int = 5, stock_b: int = 5) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID]:
    session = SessionLocal()
    try:
        first = Product(
            sku=f"PROC-A-{uuid.uuid4().hex[:8]}",
            name="A",
            category="Lighting",
            price=Decimal("10.00"),
            stock_quantity=stock_a,
            is_active=True,
        )
        second = Product(
            sku=f"PROC-B-{uuid.uuid4().hex[:8]}",
            name="B",
            category="Lighting",
            price=Decimal("3.50"),
            stock_quantity=stock_b,
            is_active=True,
        )
        session.add_all([first, second])
        session.flush()
        order = Order(
            order_number=f"ORD-{uuid.uuid4().hex[:8]}",
            idempotency_key=uuid.uuid4(),
            request_fingerprint="fingerprint",
            customer_name="Processing Customer",
            status=OrderStatus.PENDING.value,
            total_amount=Decimal("34.00"),
            dispatch_attempt=1,
            processing_attempts=0,
        )
        session.add(order)
        session.flush()
        session.add_all(
            [
                OrderItem(
                    order_id=order.id,
                    product_id=first.id,
                    quantity=2,
                    unit_price=Decimal("10.00"),
                ),
                OrderItem(
                    order_id=order.id,
                    product_id=second.id,
                    quantity=4,
                    unit_price=Decimal("3.50"),
                ),
            ]
        )
        session.commit()
        return order.id, first.id, second.id
    finally:
        session.close()


def test_confirms_multi_item_order_once() -> None:
    order_id, first_id, second_id = _seed()
    session = SessionLocal()
    try:
        assert claim_attempt(session, order_id, 1) == "claimed"
        assert apply_outcome(session, order_id, 1) == "confirmed"
    finally:
        session.close()
    check = SessionLocal()
    try:
        order = check.get(Order, order_id)
        assert order is not None
        assert order.status == OrderStatus.CONFIRMED.value
        assert order.total_amount == Decimal("34.00")
        assert check.get(Product, first_id).stock_quantity == 3
        assert check.get(Product, second_id).stock_quantity == 1
        movements = check.scalars(
            select(InventoryMovement).where(InventoryMovement.order_id == order_id)
        ).all()
        assert sorted(item.quantity_delta for item in movements) == [-4, -2]
        assert claim_attempt(check, order_id, 1) == "terminal"
        events = check.scalars(
            select(OrderEvent).where(
                OrderEvent.order_id == order_id, OrderEvent.event_type == "order_confirmed"
            )
        ).all()
        assert len(events) == 1
        assert len(movements) == 2
    finally:
        check.close()


def test_rejects_without_partial_deduction() -> None:
    order_id, first_id, second_id = _seed(stock_a=1, stock_b=5)
    session = SessionLocal()
    try:
        assert claim_attempt(session, order_id, 1) == "claimed"
        assert apply_outcome(session, order_id, 1) == "rejected"
    finally:
        session.close()
    check = SessionLocal()
    try:
        order = check.get(Order, order_id)
        assert order is not None
        assert order.status == OrderStatus.REJECTED.value
        assert "Insufficient stock" in (order.failure_reason or "")
        assert check.get(Product, first_id).stock_quantity == 1
        assert check.get(Product, second_id).stock_quantity == 5
        count = check.scalar(
            select(func.count())
            .select_from(InventoryMovement)
            .where(InventoryMovement.order_id == order_id)
        )
        assert count == 0
    finally:
        check.close()


def test_duplicate_delivery_does_not_deduct_twice() -> None:
    order_id, first_id, _second_id = _seed()
    first = SessionLocal()
    second = SessionLocal()
    try:
        assert claim_attempt(first, order_id, 1) == "claimed"
        assert apply_outcome(first, order_id, 1) == "confirmed"
        assert claim_attempt(second, order_id, 1) == "terminal"
    finally:
        first.close()
        second.close()
    check = SessionLocal()
    try:
        assert check.get(Product, first_id).stock_quantity == 3
    finally:
        check.close()


def test_second_apply_after_confirm_does_not_deduct_again() -> None:
    order_id, first_id, _second_id = _seed()
    first = SessionLocal()
    second = SessionLocal()
    try:
        assert claim_attempt(first, order_id, 1) == "claimed"
        assert claim_attempt(second, order_id, 1) == "claimed"
        assert apply_outcome(first, order_id, 1) == "confirmed"
        assert apply_outcome(second, order_id, 1) == "stale"
    finally:
        first.close()
        second.close()
    check = SessionLocal()
    try:
        assert check.get(Product, first_id).stock_quantity == 3
        assert check.get(Order, order_id).status == OrderStatus.CONFIRMED.value
        events = check.scalars(
            select(OrderEvent).where(
                OrderEvent.order_id == order_id,
                OrderEvent.event_type == "order_confirmed",
            )
        ).all()
        assert len(events) == 1
    finally:
        check.close()


def test_stale_failure_does_not_overwrite_confirmed_order() -> None:
    order_id, _first_id, _second_id = _seed()
    session = SessionLocal()
    try:
        assert claim_attempt(session, order_id, 1) == "claimed"
        assert apply_outcome(session, order_id, 1) == "confirmed"
    finally:
        session.close()
    record_exhausted_failure(order_id, 1)
    check = SessionLocal()
    try:
        order = check.get(Order, order_id)
        assert order is not None
        assert order.status == OrderStatus.CONFIRMED.value
    finally:
        check.close()


def test_competing_orders_do_not_oversell() -> None:
    session = SessionLocal()
    try:
        product = Product(
            sku=f"RACE-{uuid.uuid4().hex[:8]}",
            name="Race",
            category="Hardware",
            price=Decimal("2.00"),
            stock_quantity=5,
            is_active=True,
        )
        session.add(product)
        session.flush()
        orders = []
        for _ in range(2):
            order = Order(
                order_number=f"ORD-{uuid.uuid4().hex[:8]}",
                idempotency_key=uuid.uuid4(),
                request_fingerprint="fingerprint",
                customer_name="Race",
                status=OrderStatus.PENDING.value,
                total_amount=Decimal("6.00"),
                dispatch_attempt=1,
                processing_attempts=0,
            )
            session.add(order)
            session.flush()
            session.add(
                OrderItem(
                    order_id=order.id,
                    product_id=product.id,
                    quantity=3,
                    unit_price=Decimal("2.00"),
                )
            )
            orders.append(order.id)
        product_id = product.id
        session.commit()
    finally:
        session.close()

    def run(order_id: uuid.UUID) -> str:
        worker = SessionLocal()
        try:
            assert claim_attempt(worker, order_id, 1) == "claimed"
            return apply_outcome(worker, order_id, 1)
        finally:
            worker.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(run, orders))
    assert sorted(results) == ["confirmed", "rejected"]
    check = SessionLocal()
    try:
        stored = check.get(Product, product_id)
        assert stored is not None
        assert stored.stock_quantity == 2
    finally:
        check.close()


def test_rollback_leaves_stock_unchanged() -> None:
    order_id, first_id, second_id = _seed()
    session = SessionLocal()
    try:
        assert claim_attempt(session, order_id, 1) == "claimed"
        order = session.scalar(select(Order).where(Order.id == order_id).with_for_update())
        assert order is not None
        product = session.get(Product, first_id)
        assert product is not None
        product.stock_quantity -= 2
        session.add(
            InventoryMovement(
                product_id=first_id,
                order_id=order_id,
                quantity_delta=-2,
                reason="order_confirmed",
            )
        )
        session.flush()
        session.rollback()
    finally:
        session.close()
    check = SessionLocal()
    try:
        assert check.get(Product, first_id).stock_quantity == 5
        assert check.get(Product, second_id).stock_quantity == 5
        assert check.get(Order, order_id).status == OrderStatus.PENDING.value
        count = check.scalar(
            select(func.count())
            .select_from(InventoryMovement)
            .where(InventoryMovement.order_id == order_id)
        )
        assert count == 0
    finally:
        check.close()
