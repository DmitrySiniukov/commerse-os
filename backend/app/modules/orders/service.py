import logging
import uuid
from collections.abc import Sequence
from decimal import Decimal

from sqlalchemy import func, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.errors import AppError
from app.api.money import quantize_money
from app.core.cache import DASHBOARD_SUMMARY_KEY, cache_delete
from app.modules.orders.fingerprint import request_fingerprint
from app.modules.orders.models import Order, OrderEvent, OrderItem, OrderStatus
from app.modules.orders.publishing import publish_order_task
from app.modules.orders.schemas import DispatchRead, OrderCreate, OrderSort, SortDirection
from app.modules.products.models import Product

DISPATCH_EVENT_STATUS = {
    "dispatch_confirmed": "confirmed",
    "dispatch_failed": "failed",
    "dispatch_uncertain": "uncertain",
}
NOT_RECORDED = "No publication result has been recorded."
SORT_COLUMNS = {
    "created_at": Order.created_at,
    "total_amount": Order.total_amount,
    "status": Order.status,
    "order_number": Order.order_number,
    "customer_name": Order.customer_name,
}


def dispatch_for(order: Order, events: Sequence[OrderEvent]) -> DispatchRead:
    for event in reversed(list(events)):
        status = DISPATCH_EVENT_STATUS.get(event.event_type)
        if status is None:
            continue
        details = event.details if isinstance(event.details, dict) else {}
        recorded_attempt = details.get("attempt")
        if recorded_attempt is not None and recorded_attempt != order.dispatch_attempt:
            continue
        detail = details.get("detail")
        return DispatchRead(
            status=status,  # type: ignore[arg-type]
            attempt=order.dispatch_attempt,
            detail=detail if isinstance(detail, str) else None,
        )
    return DispatchRead(
        status="not_dispatched",
        attempt=order.dispatch_attempt,
        detail=None if order.status != OrderStatus.PENDING.value else NOT_RECORDED,
    )


def _invalidate_dashboard() -> None:
    cache_delete(DASHBOARD_SUMMARY_KEY)


def _like(term: str) -> str:
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def get_order(session: Session, order_id: uuid.UUID) -> Order:
    order = session.get(Order, order_id)
    if order is None:
        raise AppError(404, "order_not_found", "Order was not found.")
    return order


def list_orders(
    session: Session,
    *,
    page: int,
    page_size: int,
    search: str | None,
    status: OrderStatus | None,
    sort: OrderSort,
    direction: SortDirection,
) -> tuple[Sequence[Order], int]:
    query = select(Order)
    count_query = select(func.count()).select_from(Order)
    if status is not None:
        query = query.where(Order.status == status.value)
        count_query = count_query.where(Order.status == status.value)
    if search:
        pattern = _like(search.strip())
        predicate = or_(
            Order.order_number.ilike(pattern, escape="\\"),
            Order.customer_name.ilike(pattern, escape="\\"),
        )
        query = query.where(predicate)
        count_query = count_query.where(predicate)
    column = SORT_COLUMNS[sort]
    ordering = column.asc() if direction == "asc" else column.desc()
    total = session.scalar(count_query) or 0
    rows = session.scalars(
        query.order_by(ordering, Order.id.asc()).offset((page - 1) * page_size).limit(page_size)
    ).all()
    return rows, total


def list_events(
    session: Session, order_id: uuid.UUID, *, page: int, page_size: int
) -> tuple[Sequence[OrderEvent], int]:
    get_order(session, order_id)
    total = session.scalar(
        select(func.count()).select_from(OrderEvent).where(OrderEvent.order_id == order_id)
    )
    rows = session.scalars(
        select(OrderEvent)
        .where(OrderEvent.order_id == order_id)
        .order_by(OrderEvent.created_at.asc(), OrderEvent.id.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return rows, total or 0


def order_items(session: Session, order_id: uuid.UUID) -> Sequence[tuple[OrderItem, Product]]:
    rows = session.execute(
        select(OrderItem, Product)
        .join(Product, Product.id == OrderItem.product_id)
        .where(OrderItem.order_id == order_id)
        .order_by(Product.sku.asc())
    ).all()
    return [(item, product) for item, product in rows]


def order_events(session: Session, order_id: uuid.UUID) -> Sequence[OrderEvent]:
    return session.scalars(
        select(OrderEvent)
        .where(OrderEvent.order_id == order_id)
        .order_by(OrderEvent.created_at.asc(), OrderEvent.id.asc())
    ).all()


def _load_existing(session: Session, key: uuid.UUID, fingerprint: str) -> Order:
    existing = session.scalar(select(Order).where(Order.idempotency_key == key))
    if existing is None:
        raise AppError(409, "idempotency_conflict", "Idempotency key is already in use.")
    if existing.request_fingerprint != fingerprint:
        raise AppError(
            409,
            "idempotency_conflict",
            "This idempotency key was already used with a different order payload.",
        )
    return existing


def create_order(session: Session, payload: OrderCreate) -> tuple[Order, bool]:
    product_ids = [item.product_id for item in payload.items]
    if len(product_ids) != len(set(product_ids)):
        raise AppError(422, "duplicate_product", "An order cannot contain the same product twice.")
    customer_name = payload.customer_name.strip()
    if not customer_name:
        raise AppError(422, "validation_error", "Customer name is required.")
    fingerprint = request_fingerprint(
        customer_name,
        [(item.product_id, item.quantity) for item in payload.items],
    )
    existing = session.scalar(select(Order).where(Order.idempotency_key == payload.idempotency_key))
    if existing is not None:
        if existing.request_fingerprint != fingerprint:
            raise AppError(
                409,
                "idempotency_conflict",
                "This idempotency key was already used with a different order payload.",
            )
        return existing, False

    products = session.scalars(select(Product).where(Product.id.in_(product_ids))).all()
    by_id = {product.id: product for product in products}
    missing = [str(product_id) for product_id in product_ids if product_id not in by_id]
    if missing:
        raise AppError(422, "product_not_found", "One or more products were not found.", missing)
    inactive = [product.sku for product in products if not product.is_active]
    if inactive:
        raise AppError(422, "product_inactive", "Archived products cannot be ordered.", inactive)

    total = Decimal("0")
    lines: list[tuple[Product, int, Decimal]] = []
    for item in payload.items:
        product = by_id[item.product_id]
        unit_price = quantize_money(product.price)
        total += quantize_money(unit_price * item.quantity)
        lines.append((product, item.quantity, unit_price))
    total = quantize_money(total)

    order = Order(
        idempotency_key=payload.idempotency_key,
        request_fingerprint=fingerprint,
        customer_name=customer_name,
        status=OrderStatus.PENDING.value,
        total_amount=total,
        failure_reason=None,
        dispatch_attempt=0,
        processing_attempts=0,
    )
    session.add(order)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        return _load_existing(session, payload.idempotency_key, fingerprint), False

    for product, quantity, unit_price in lines:
        session.add(
            OrderItem(
                order_id=order.id,
                product_id=product.id,
                quantity=quantity,
                unit_price=unit_price,
            )
        )
    session.add(
        OrderEvent(
            order_id=order.id,
            event_type="order_created",
            details={
                "customer_name": customer_name,
                "item_count": len(lines),
                "total_amount": format(total, "f"),
            },
        )
    )
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        return _load_existing(session, payload.idempotency_key, fingerprint), False
    session.refresh(order)
    _invalidate_dashboard()
    logger = logging.getLogger(__name__)
    logger.info("order persisted", extra={"order_id": str(order.id), "order_status": order.status})
    try:
        _publish_and_record(session, order)
    except Exception:
        logger.exception(
            "publication failed",
            extra={"order_id": str(order.id), "error_type": "publish"},
        )
    session.refresh(order)
    return order, True


def _publish_and_record(session: Session, order: Order) -> DispatchRead:
    attempt = _advance_attempt(session, order.id, redispatched=False)
    outcome = publish_order_task(order.id, attempt)
    _record_dispatch(session, order.id, outcome)
    return outcome


def _advance_attempt(session: Session, order_id: uuid.UUID, *, redispatched: bool) -> int:
    session.execute(text("SET LOCAL lock_timeout = '5s'"))
    order = session.scalar(select(Order).where(Order.id == order_id).with_for_update())
    if order is None:
        raise AppError(404, "order_not_found", "Order was not found.")
    if order.status in {OrderStatus.CONFIRMED.value, OrderStatus.REJECTED.value}:
        session.rollback()
        raise AppError(
            409,
            "order_not_retryable",
            "Confirmed and rejected orders cannot be redispatched.",
        )
    if order.status == OrderStatus.FAILED.value:
        order.status = OrderStatus.PENDING.value
        order.failure_reason = None
    elif order.status != OrderStatus.PENDING.value:
        session.rollback()
        raise AppError(409, "order_not_retryable", "This order cannot be redispatched.")
    order.dispatch_attempt += 1
    order.processing_attempts = 0
    attempt = order.dispatch_attempt
    if redispatched:
        session.add(
            OrderEvent(
                order_id=order.id,
                event_type="order_redispatched",
                details={"attempt": attempt},
            )
        )
    session.commit()
    return attempt


def _record_dispatch(session: Session, order_id: uuid.UUID, outcome: DispatchRead) -> None:
    event_type = {
        "confirmed": "dispatch_confirmed",
        "failed": "dispatch_failed",
        "uncertain": "dispatch_uncertain",
    }[outcome.status]
    session.execute(text("SET LOCAL lock_timeout = '5s'"))
    order = session.scalar(select(Order).where(Order.id == order_id).with_for_update())
    if order is None:
        session.rollback()
        return
    session.add(
        OrderEvent(
            order_id=order.id,
            event_type=event_type,
            details={"attempt": outcome.attempt, "detail": outcome.detail},
        )
    )
    session.commit()


def redispatch(session: Session, order_id: uuid.UUID) -> Order:
    _advance_attempt(session, order_id, redispatched=True)
    order = get_order(session, order_id)
    outcome = publish_order_task(order.id, order.dispatch_attempt)
    _record_dispatch(session, order.id, outcome)
    session.refresh(order)
    return order
