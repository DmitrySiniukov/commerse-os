import logging
from datetime import UTC, datetime

from sqlalchemy import select, text

from app.core.database import SessionLocal
from app.core.logging import configure_logging
from app.modules.inventory.models import InventoryMovement
from app.modules.orders.models import Order, OrderEvent, OrderItem
from app.modules.products.models import Product
from app.scripts.demo_data import HARBOR_SKU, build_demo_dataset

logger = logging.getLogger(__name__)


def seed() -> None:
    configure_logging()
    session = SessionLocal()
    try:
        existing = session.scalar(select(Product.id).where(Product.sku == HARBOR_SKU))
        if existing is not None:
            logger.info("demo seed already applied")
            return
        dataset = build_demo_dataset(datetime.now(UTC))
        now = datetime.now(UTC)
        for product in dataset.products:
            session.add(
                Product(
                    id=product.id,
                    sku=product.sku,
                    name=product.name,
                    category=product.category,
                    price=product.price,
                    stock_quantity=product.stock_quantity,
                    is_active=True,
                    created_at=now,
                    updated_at=now,
                )
            )
        session.flush()
        for order in dataset.orders:
            session.add(
                Order(
                    id=order.id,
                    order_number=order.order_number,
                    idempotency_key=order.idempotency_key,
                    request_fingerprint=order.request_fingerprint,
                    customer_name=order.customer_name,
                    status=order.status,
                    total_amount=order.total_amount,
                    failure_reason=order.failure_reason,
                    dispatch_attempt=0,
                    processing_attempts=0,
                    created_at=order.created_at,
                    updated_at=order.created_at,
                )
            )
        session.flush()
        for order in dataset.orders:
            for item in order.items:
                session.add(
                    OrderItem(
                        id=item.id,
                        order_id=order.id,
                        product_id=item.product_id,
                        quantity=item.quantity,
                        unit_price=item.unit_price,
                    )
                )
            for event in order.events:
                session.add(
                    OrderEvent(
                        id=event.id,
                        order_id=order.id,
                        event_type=event.event_type,
                        details=event.details,
                        created_at=event.created_at,
                    )
                )
        for movement in dataset.movements:
            session.add(
                InventoryMovement(
                    id=movement.id,
                    product_id=movement.product_id,
                    order_id=movement.order_id,
                    quantity_delta=movement.quantity_delta,
                    reason=movement.reason,
                    created_at=movement.created_at,
                )
            )
        session.execute(
            text("SELECT setval('order_number_seq', :next_value)"),
            {"next_value": len(dataset.orders)},
        )
        session.commit()
        logger.info(
            "seeded %s products and %s orders",
            len(dataset.products),
            len(dataset.orders),
        )
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


if __name__ == "__main__":
    seed()
