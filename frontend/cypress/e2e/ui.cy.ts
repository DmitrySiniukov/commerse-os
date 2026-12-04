function assertIsolatedStack() {
  const baseUrl = Cypress.config("baseUrl") ?? "";
  if ([":3000", ":8000"].some((port) => baseUrl.includes(port))) {
    throw new Error(`Browser tests refuse ${baseUrl}. Use the isolated stack.`);
  }
}

function uniqueSku(label: string) {
  return `UI-${label}-${Date.now()}-${Cypress._.random(1000, 9999)}`;
}

function createProduct(sku: string, price: string, stock: number) {
  return cy
    .request("POST", "/api/v1/products", {
      sku,
      name: sku,
      category: "Cypress",
      price,
      stock_quantity: stock,
    })
    .its("body");
}

function waitForRabbit(attempts = 30): Cypress.Chainable {
  return cy
    .exec("docker inspect -f '{{.State.Health.Status}}' commerse-os-cypress-rabbitmq-1", {
      failOnNonZeroExit: false,
    })
    .then((result) => {
      if (result.stdout.includes("healthy")) {
        return;
      }
      if (attempts <= 1) {
        throw new Error(`isolated RabbitMQ did not become healthy: ${result.stdout}`);
      }
      return cy
        .then(
          () =>
            new Cypress.Promise((resolve) => {
              setTimeout(resolve, 1000);
            }),
        )
        .then(() => waitForRabbit(attempts - 1));
    });
}

function addLine(sku: string, quantity: string) {
  cy.get("[data-cy=order-product-picker]").clear().type(sku);
  cy.contains("button", sku).click();
  cy.get("[data-cy=order-quantity]").last().clear().type(quantity);
}

describe("operations workspace", () => {
  before(() => {
    assertIsolatedStack();
  });

  it("creates, edits, adjusts, and archives a product", () => {
    const sku = uniqueSku("LAMP");
    cy.visit("/products");
    cy.get("[data-cy=product-add]").click();
    cy.get("[data-cy=product-sku]").type(sku);
    cy.get("[data-cy=product-name]").type("Cypress Desk Lamp");
    cy.contains("label", "Category").find("input").type("Lighting");
    cy.contains("label", "Price").find("input").type("18.50");
    cy.contains("label", "Opening stock").find("input").clear().type("4");
    cy.get("[data-cy=product-save]").click();
    cy.get("[data-cy=product-search]").clear().type(sku);
    cy.contains("tr", sku).should("be.visible");
    cy.contains("tr", sku).contains("button", "Edit").click();
    cy.get("[data-cy=product-name]").clear().type("Cypress Desk Lamp Updated");
    cy.get("[data-cy=product-save]").click();
    cy.contains("tr", sku).should("contain", "Cypress Desk Lamp Updated");
    cy.contains("tr", sku).find("[data-cy=product-stock-adjust]").click();
    cy.contains("label", "Quantity change").find("input").clear().type("2");
    cy.contains("button", "Save adjustment").click();
    cy.contains("tr", sku).should("contain", "6");
    cy.contains("tr", sku).find("[data-cy=inventory-history]").click();
    cy.contains("manual_adjustment").should("be.visible");
    cy.contains("button", "Close history").click();
    cy.contains("tr", sku).contains("button", "Archive").click();
    cy.contains("button", `Archive ${sku}`).click();
    cy.contains("label", "Archived").click();
    cy.contains(sku).should("be.visible");
    cy.request(`/api/v1/products?search=${sku}&include_archived=true`).then((response) => {
      expect(response.body.items[0].stock_quantity).to.eq(6);
      expect(response.body.items[0].is_active).to.eq(false);
    });
  });

  it("confirms a multi-item order and deducts stock once", () => {
    const lamp = uniqueSku("ORDER");
    const cord = uniqueSku("CORD");
    createProduct(lamp, "10.00", 8);
    createProduct(cord, "5.50", 4);
    cy.visit("/orders/new");
    cy.get("[data-cy=order-customer]").type("Harbor Studio");
    addLine(lamp, "2");
    addLine(cord, "1");
    cy.get("[data-cy=estimated-total]").should("contain", "$25.50");
    cy.get("[data-cy=order-submit]").click();
    cy.get("[data-cy=order-status]", { timeout: 20000 }).should("contain", "Confirmed");
    cy.get("[data-cy=authoritative-total]").should("contain", "$25.50");
    cy.get("[data-cy=dispatch-status]").should("contain", "Broker accepted");
    cy.request(`/api/v1/products?search=${lamp}`).its("body.items.0.stock_quantity").should("eq", 6);
    cy.request(`/api/v1/products?search=${cord}`).its("body.items.0.stock_quantity").should("eq", 3);
    cy.request(`/api/v1/products?search=${lamp}`)
      .its("body.items.0.id")
      .then((productId) => {
        cy.request(`/api/v1/products/${productId}/inventory-movements`).then((movements) => {
          const deductions = movements.body.items.filter(
            (item: { quantity_delta: number }) => item.quantity_delta < 0,
          );
          expect(deductions).to.have.length(1);
          expect(deductions[0].quantity_delta).to.eq(-2);
        });
      });
  });

  it("rejects an order that exceeds stock without deducting", () => {
    const sku = uniqueSku("SHORT");
    createProduct(sku, "9.00", 1);
    cy.visit("/orders/new");
    cy.get("[data-cy=order-customer]").type("Short Stock");
    addLine(sku, "5");
    cy.get("[data-cy=order-submit]").click();
    cy.get("[data-cy=order-status]", { timeout: 20000 }).should("contain", "Rejected");
    cy.get("[data-cy=order-rejection-reason]").should("be.visible");
    cy.request(`/api/v1/products?search=${sku}`).its("body.items.0.stock_quantity").should("eq", 1);
  });

  it("retries an ambiguous create with the original key", () => {
    const sku = uniqueSku("AMBIG");
    createProduct(sku, "12.00", 5);
    let dropped = false;
    cy.intercept("POST", "/api/v1/orders", (request) => {
      request.continue((response) => {
        if (!dropped) {
          dropped = true;
          response.send({
            statusCode: 502,
            body: { code: "bad_gateway", message: "The response was lost after the server accepted the order." },
          });
        }
      });
    });
    cy.visit("/orders/new");
    cy.get("[data-cy=order-customer]").type("Retry Buyer");
    addLine(sku, "2");
    cy.get("[data-cy=order-submit]").click();
    cy.get("[data-cy=order-submission-ambiguous]", { timeout: 20000 }).should("be.visible");
    cy.get("[data-cy=order-submission-retry]").should("be.visible").click();
    cy.get("[data-cy=order-status]", { timeout: 20000 }).should("contain", "Confirmed");
    cy.request(`/api/v1/products?search=${sku}`).then((found) => {
      expect(found.body.items[0].stock_quantity).to.eq(3);
      const productId = found.body.items[0].id as string;
      cy.request(`/api/v1/products/${productId}/inventory-movements`).then((movements) => {
        const deductions = movements.body.items.filter(
          (item: { quantity_delta: number }) => item.quantity_delta < 0,
        );
        expect(deductions).to.have.length(1);
      });
    });
  });

  it("shows a created product in the dashboard after refresh", () => {
    cy.visit("/");
    cy.contains("[data-cy=dashboard-kpi]", "Active products")
      .invoke("text")
      .then((text) => {
        const before = Number(text.match(/(\d+)/)?.[1]);
        const sku = uniqueSku("DASH");
        cy.request("POST", "/api/v1/products", {
          sku,
          name: sku,
          category: "Cypress",
          price: "3.00",
          stock_quantity: 2,
        });
        cy.get("[data-cy=dashboard-refresh]").click();
        cy.contains("[data-cy=dashboard-kpi]", "Active products").should("contain", String(before + 1));
      });
  });
});

describe("dispatch recovery", () => {
  before(() => {
    assertIsolatedStack();
  });

  afterEach(() => {
    cy.exec("docker start commerse-os-cypress-rabbitmq-1", { failOnNonZeroExit: false });
  });

  it("keeps the order and retries dispatch after the isolated broker returns", () => {
    const sku = uniqueSku("RETRY");
    createProduct(sku, "8.00", 4);
    cy.exec("docker stop commerse-os-cypress-rabbitmq-1", { timeout: 60000 });
    cy.visit("/orders/new");
    cy.get("[data-cy=order-customer]").type("Broker Down");
    addLine(sku, "1");
    cy.get("[data-cy=order-submit]").click();
    cy.get("[data-cy=dispatch-status]", { timeout: 20000 }).should("contain", "Dispatch failed");
    cy.get("[data-cy=order-status]").should("contain", "Pending");
    cy.exec("docker start commerse-os-cypress-rabbitmq-1", { timeout: 60000 });
    waitForRabbit();
    cy.get("[data-cy=order-redispatch]").click();
    cy.get("[data-cy=order-status]", { timeout: 30000 }).should("contain", "Confirmed");
    cy.request(`/api/v1/products?search=${sku}`).its("body.items.0.stock_quantity").should("eq", 3);
  });
});
