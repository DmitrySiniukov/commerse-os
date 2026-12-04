function assertIsolatedStack() {
  const baseUrl = Cypress.config("baseUrl") ?? "";
  const demoPorts = [":3000", ":8000"];
  if (demoPorts.some((port) => baseUrl.includes(port))) {
    throw new Error(
      `API tests refuse ${baseUrl}. Point CYPRESS_BASE_URL at the isolated stack, not the demo.`,
    );
  }
}

function uniqueSku(label: string) {
  return `CYP-${label}-${Date.now()}-${Cypress._.random(1000, 9999)}`;
}

describe("catalog, inventory, and orders", () => {
  before(() => {
    assertIsolatedStack();
  });

  it("manages a product and its inventory", () => {
    const sku = uniqueSku("LAMP");
    cy.request("POST", "/api/v1/products", {
      sku,
      name: "Cypress Lamp",
      category: "Cypress",
      price: "15.25",
      stock_quantity: 4,
    }).then((created) => {
      expect(created.status).to.eq(201);
      expect(created.body.sku).to.eq(sku);
      expect(created.body.price).to.eq("15.25");
      const productId = created.body.id as string;

      cy.request("GET", `/api/v1/products/${productId}`).its("status").should("eq", 200);
      cy.request("PATCH", `/api/v1/products/${productId}`, { name: "Cypress Lamp Updated" })
        .its("body.name")
        .should("eq", "Cypress Lamp Updated");
      cy.request(`/api/v1/products?search=${sku}`).then((found) => {
        expect(found.body.total).to.eq(1);
        expect(found.body.items[0].id).to.eq(productId);
      });

      cy.request("POST", `/api/v1/products/${productId}/inventory-adjustments`, {
        quantity_delta: 2,
        reason: "received",
      })
        .its("body.stock_quantity")
        .should("eq", 6);
      cy.request("POST", `/api/v1/products/${productId}/inventory-adjustments`, {
        quantity_delta: -1,
        reason: "damaged",
      })
        .its("body.stock_quantity")
        .should("eq", 5);
      cy.request(`/api/v1/products/${productId}/inventory-movements`).then((movements) => {
        expect(movements.body.total).to.eq(2);
        expect(movements.body.items[0].reason).to.eq("manual_adjustment");
      });
      cy.request({
        method: "POST",
        url: `/api/v1/products/${productId}/inventory-adjustments`,
        body: { quantity_delta: -20, reason: "too many" },
        failOnStatusCode: false,
      }).then((rejected) => {
        expect(rejected.status).to.eq(422);
        expect(rejected.body.code).to.eq("negative_stock");
      });
      cy.request("GET", `/api/v1/products/${productId}`).its("body.stock_quantity").should("eq", 5);
    });

    cy.request({
      method: "POST",
      url: "/api/v1/products",
      body: {
        sku,
        name: "Duplicate",
        category: "Cypress",
        price: "1.00",
        stock_quantity: 1,
      },
      failOnStatusCode: false,
    }).then((duplicate) => {
      expect(duplicate.status).to.eq(409);
      expect(duplicate.body.code).to.eq("duplicate_sku");
    });

    cy.request({
      method: "POST",
      url: "/api/v1/products",
      body: {
        sku: uniqueSku("BAD"),
        name: "Bad",
        category: "Cypress",
        price: "-1.00",
        stock_quantity: 1,
      },
      failOnStatusCode: false,
    })
      .its("status")
      .should("eq", 422);
  });

  it("creates a pending order and enforces idempotency", () => {
    const lampSku = uniqueSku("ORDL");
    const cordSku = uniqueSku("ORDC");
    cy.request("POST", "/api/v1/products", {
      sku: lampSku,
      name: "Order Lamp",
      category: "Cypress",
      price: "10.00",
      stock_quantity: 8,
    }).then((lamp) => {
      cy.request("POST", "/api/v1/products", {
        sku: cordSku,
        name: "Order Cord",
        category: "Cypress",
        price: "3.50",
        stock_quantity: 8,
      }).then((cord) => {
        const idempotencyKey = crypto.randomUUID();
        const payload = {
          idempotency_key: idempotencyKey,
          customer_name: `Cypress Buyer ${lampSku}`,
          items: [
            { product_id: lamp.body.id, quantity: 2 },
            { product_id: cord.body.id, quantity: 4 },
          ],
        };
        cy.request("POST", "/api/v1/orders", payload).then((created) => {
          expect(created.status).to.eq(202);
          expect(created.body.status).to.eq("PENDING");
          expect(created.body.total_amount).to.eq("34.00");
          expect(created.body.dispatch.status).to.eq("not_dispatched");
          expect(created.body.items).to.have.length(2);
          cy.request("POST", "/api/v1/orders", payload).then((replay) => {
            expect(replay.status).to.eq(200);
            expect(replay.body.id).to.eq(created.body.id);
          });
          cy.request({
            method: "POST",
            url: "/api/v1/orders",
            body: {
              ...payload,
              items: [{ product_id: lamp.body.id, quantity: 1 }],
            },
            failOnStatusCode: false,
          }).then((conflict) => {
            expect(conflict.status).to.eq(409);
            expect(conflict.body.code).to.eq("idempotency_conflict");
          });
        });
      });
    });
  });
});
