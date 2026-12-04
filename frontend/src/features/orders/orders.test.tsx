import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";

import { createQueryClient } from "../../app/queryClient";
import { routes } from "../../app/router";
import { ToastProvider } from "../../components/ui/Toast";
import type { Order } from "../../lib/api/types";

const productId = "11111111-1111-4111-8111-111111111111";

const product = {
  id: productId,
  sku: "LAMP",
  name: "Lamp",
  category: "Lighting",
  price: "10.10",
  stock_quantity: 5,
  stock_status: "in_stock",
  is_active: true,
  created_at: "2026-12-04T10:00:00Z",
  updated_at: "2026-12-04T10:00:00Z",
};

function orderFixture(overrides: Partial<Order> = {}): Order {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    order_number: "ORD-000123",
    customer_name: "Northwind",
    status: "PENDING",
    total_amount: "20.20",
    failure_reason: null,
    created_at: "2026-12-04T10:00:00Z",
    updated_at: "2026-12-04T10:00:00Z",
    idempotency_key: "33333333-3333-4333-8333-333333333333",
    dispatch: { status: "confirmed", attempt: 1, detail: null },
    items: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        product_id: productId,
        sku: "LAMP",
        name: "Lamp",
        quantity: 2,
        unit_price: "10.10",
      },
    ],
    events: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        event_type: "order_created",
        details: { total_amount: "20.20" },
        created_at: "2026-12-04T10:00:00Z",
      },
    ],
    ...overrides,
  };
}

function renderAt(path: string) {
  const memoryRouter = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <ToastProvider>
        <RouterProvider router={memoryRouter} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("order submission", () => {
  afterEach(() => {
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it("shows a decimal-safe estimate and does not add the same product twice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ items: [product], page: 1, page_size: 8, total: 1 })),
    );
    renderAt("/orders/new");
    fireEvent.change(screen.getByLabelText("Customer name"), { target: { value: "Northwind" } });
    fireEvent.change(screen.getByLabelText("Add a product"), { target: { value: "Lamp" } });
    fireEvent.click(await screen.findByRole("button", { name: /Lamp/ }));
    expect(await screen.findByRole("button", { name: /Lamp/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Quantity for Lamp"), { target: { value: "2" } });
    expect(document.querySelector("[data-cy=estimated-total]")).toHaveTextContent("$20.20");
  });

  it("reuses the stored key after a network failure and does not replace it on 409", async () => {
    const calls: Array<{ idempotency_key: string; customer_name: string; items: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/products")) {
          return json({ items: [product], page: 1, page_size: 8, total: 1 });
        }
        const body = JSON.parse(String(init?.body)) as {
          idempotency_key: string;
          customer_name: string;
          items: unknown;
        };
        calls.push(body);
        if (calls.length === 1) {
          throw new TypeError("network down");
        }
        return json(
          {
            code: "idempotency_conflict",
            message: "This idempotency key was already used with a different order payload.",
            details: [],
          },
          409,
        );
      }),
    );
    renderAt("/orders/new");
    fireEvent.change(screen.getByLabelText("Customer name"), { target: { value: "Northwind" } });
    fireEvent.change(screen.getByLabelText("Add a product"), { target: { value: "Lamp" } });
    fireEvent.click(await screen.findByRole("button", { name: /Lamp/ }));
    const stored = JSON.parse(sessionStorage.getItem("commerse-os.order-submission") ?? "{}") as {
      idempotencyKey: string;
    };
    fireEvent.click(screen.getByRole("button", { name: "Submit order" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit order" }));
    expect(await screen.findByText(/same idempotency key/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry submission" }));
    expect(await screen.findByText(/already used/)).toBeInTheDocument();
    expect(calls).toHaveLength(2);
    expect(calls[0]?.idempotency_key).toBe(stored.idempotencyKey);
    expect(calls[1]?.idempotency_key).toBe(calls[0]?.idempotency_key);
    expect(calls[0]?.customer_name).toBe("Northwind");
  });
});

describe("order detail", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("separates broker acceptance from order confirmation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(orderFixture({ status: "CONFIRMED" }))));
    renderAt("/orders/22222222-2222-4222-8222-222222222222");
    expect(await screen.findByText("Confirmed")).toBeInTheDocument();
    expect(screen.getByText("Broker accepted")).toBeInTheDocument();
    expect(document.querySelector("[data-cy=authoritative-total]")).toHaveTextContent("$20.20");
    expect(screen.queryByRole("button", { name: "Retry dispatch" })).not.toBeInTheDocument();
  });

  it("shows a rejection reason and does not offer redispatch", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(
          orderFixture({
            status: "REJECTED",
            failure_reason: "LAMP does not have enough stock",
          }),
        ),
      ),
    );
    renderAt("/orders/22222222-2222-4222-8222-222222222222");
    expect(await screen.findByText("LAMP does not have enough stock")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry dispatch" })).not.toBeInTheDocument();
  });

  it("offers redispatch while the order is pending", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(orderFixture({ dispatch: { status: "failed", attempt: 1, detail: null } }))),
    );
    renderAt("/orders/22222222-2222-4222-8222-222222222222");
    expect(await screen.findByRole("button", { name: "Retry dispatch" })).toBeInTheDocument();
    expect(screen.getByText("Dispatch failed")).toBeInTheDocument();
  });
});
