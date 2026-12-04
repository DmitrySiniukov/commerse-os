from fastapi import FastAPI

from app.api.errors import register_exception_handlers
from app.api.health import router as health_router
from app.core.logging import configure_logging
from app.modules.activity.router import router as activity_router
from app.modules.dashboard.router import router as dashboard_router
from app.modules.orders.router import router as orders_router
from app.modules.products.router import router as products_router

configure_logging()

app = FastAPI(title="commerse-os", version="0.1.0")
register_exception_handlers(app)
app.include_router(health_router)
app.include_router(products_router)
app.include_router(orders_router)
app.include_router(dashboard_router)
app.include_router(activity_router)
