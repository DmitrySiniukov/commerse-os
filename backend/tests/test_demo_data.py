from datetime import UTC, datetime
from decimal import Decimal

from app.scripts.demo_data import HARBOR_SKU, build_demo_dataset

NOW = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)


def test_demo_dataset_is_deterministic_and_consistent() -> None:
    first = build_demo_dataset(NOW)
    second = build_demo_dataset(NOW)
    assert first == second

    assert len(first.products) == 55
    assert len(first.orders) == 100
    harbor = next(product for product in first.products if product.sku == HARBOR_SKU)
    assert harbor.stock_quantity == 5
    low_or_out = [product for product in first.products if product.stock_quantity <= 5]
    assert len(low_or_out) >= 5

    products = {product.id: product for product in first.products}
    deltas = {product.id: 0 for product in first.products}
    for movement in first.movements:
        deltas[movement.product_id] += movement.quantity_delta
    for product in first.products:
        assert product.stock_quantity >= 0
        assert product.initial_stock + deltas[product.id] == product.stock_quantity

    confirmed = [order for order in first.orders if order.status == "CONFIRMED"]
    rejected = [order for order in first.orders if order.status == "REJECTED"]
    assert len(confirmed) == 80
    assert len(rejected) == 20
    movement_orders = {movement.order_id for movement in first.movements}
    assert movement_orders.isdisjoint({order.id for order in rejected})

    ordered_skus = {item.sku for order in first.orders for item in order.items}
    assert HARBOR_SKU not in ordered_skus

    for order in first.orders:
        total = sum((item.unit_price * item.quantity for item in order.items), Decimal("0.00"))
        assert order.total_amount == total
        assert all(item.quantity > 0 for item in order.items)
        for item in order.items:
            assert products[item.product_id].price == item.unit_price
