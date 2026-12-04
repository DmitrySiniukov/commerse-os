import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, field_serializer

from app.api.money import money_str

StockStatus = Literal["in_stock", "low_stock", "out_of_stock"]
ProductSort = Literal["name", "price", "stock_quantity", "created_at"]
SortDirection = Literal["asc", "desc"]


class ProductCreate(BaseModel):
    sku: str = Field(min_length=2, max_length=64)
    name: str = Field(min_length=1, max_length=200)
    category: str = Field(min_length=1, max_length=80)
    price: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    stock_quantity: int = Field(ge=0)


class ProductUpdate(BaseModel):
    sku: str | None = Field(default=None, min_length=2, max_length=64)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    category: str | None = Field(default=None, min_length=1, max_length=80)
    price: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    is_active: bool | None = None


class ProductRead(BaseModel):
    id: uuid.UUID
    sku: str
    name: str
    category: str
    price: Decimal
    stock_quantity: int
    stock_status: StockStatus
    is_active: bool
    created_at: datetime
    updated_at: datetime

    @field_serializer("price")
    def serialize_price(self, value: Decimal) -> str:
        return money_str(value)


class ProductPage(BaseModel):
    items: list[ProductRead]
    page: int
    page_size: int
    total: int


class InventoryAdjustmentCreate(BaseModel):
    quantity_delta: int = Field(description="Non-zero signed change in units.")
    reason: str = Field(min_length=1, max_length=200)


class InventoryMovementRead(BaseModel):
    id: uuid.UUID
    product_id: uuid.UUID
    order_id: uuid.UUID | None
    quantity_delta: int
    reason: str
    created_at: datetime


class MovementPage(BaseModel):
    items: list[InventoryMovementRead]
    page: int
    page_size: int
    total: int
