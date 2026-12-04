describe("application smoke", () => {
  it("loads the shell and the seeded catalog through the same origin", () => {
    cy.visit("/");
    cy.get("[data-cy=app-shell]").should("be.visible");
    cy.contains("commerse-os").should("be.visible");
    cy.get("[data-cy=page-title]").should("contain", "Overview");

    cy.request("/health/ready").then((response) => {
      expect(response.status).to.eq(200);
      expect(response.body.postgres).to.eq("ok");
    });

    cy.request("/api/v1/products?search=LMP-HARBOR-005").then((response) => {
      expect(response.status).to.eq(200);
      expect(response.body.total).to.eq(1);
      expect(response.body.items[0].sku).to.eq("LMP-HARBOR-005");
      expect(response.body.items[0].stock_quantity).to.eq(5);
    });
  });
});
