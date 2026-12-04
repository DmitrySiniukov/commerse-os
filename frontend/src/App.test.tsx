import { render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";

import { routes } from "./app/router";

describe("application shell", () => {
  it("shows the product name", () => {
    const memoryRouter = createMemoryRouter(routes, { initialEntries: ["/"] });
    render(<RouterProvider router={memoryRouter} />);
    expect(screen.getByRole("heading", { name: "commerse-os" })).toBeInTheDocument();
  });

  it("keeps a direct order route on reload", () => {
    const memoryRouter = createMemoryRouter(routes, {
      initialEntries: ["/orders/new"],
    });
    render(<RouterProvider router={memoryRouter} />);
    expect(screen.getByRole("heading", { name: "Create order" })).toBeInTheDocument();
  });
});
