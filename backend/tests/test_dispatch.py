from types import SimpleNamespace

from app.modules.orders.service import dispatch_for


def test_dispatch_projection_ignores_an_older_attempt() -> None:
    order = SimpleNamespace(dispatch_attempt=2, status="PENDING")
    events = [
        SimpleNamespace(event_type="dispatch_failed", details={"attempt": 1, "detail": "down"}),
    ]
    result = dispatch_for(order, events)  # type: ignore[arg-type]
    assert result.status == "not_dispatched"
    assert result.attempt == 2


def test_dispatch_projection_uses_the_current_attempt() -> None:
    order = SimpleNamespace(dispatch_attempt=2, status="PENDING")
    events = [
        SimpleNamespace(event_type="dispatch_failed", details={"attempt": 1, "detail": "down"}),
        SimpleNamespace(event_type="dispatch_confirmed", details={"attempt": 2, "detail": None}),
    ]
    result = dispatch_for(order, events)  # type: ignore[arg-type]
    assert result.status == "confirmed"
    assert result.attempt == 2
