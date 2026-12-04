import { createBrowserRouter } from "react-router-dom";

import { AppShell, PlaceholderPage } from "../components/layout/AppShell";

export const routes = [
  {
    element: <AppShell />,
    children: [
      {
        path: "/",
        element: (
          <PlaceholderPage
            title="commerse-os"
            body="Local demonstration shell. Catalog, orders, and activity screens connect to the API in the next milestones. No sample metrics are shown here."
          />
        ),
      },
      {
        path: "/products",
        element: (
          <PlaceholderPage
            title="Products"
            body="The product catalog will list live PostgreSQL data. This foundation build does not invent catalog rows in the browser."
          />
        ),
      },
      {
        path: "/orders",
        element: (
          <PlaceholderPage
            title="Orders"
            body="Order management arrives after the API and worker can create and process orders."
          />
        ),
      },
      {
        path: "/orders/new",
        element: (
          <PlaceholderPage
            title="Create order"
            body="The order form will keep one idempotency key for the logical order. It is not available in this foundation build."
          />
        ),
      },
      {
        path: "/orders/:id",
        element: (
          <PlaceholderPage
            title="Order details"
            body="Order status will come from the API. This page does not confirm or reject an order on its own."
          />
        ),
      },
      {
        path: "/activity",
        element: (
          <PlaceholderPage
            title="Activity"
            body="Processing events will be read from the database once orders move through the worker."
          />
        ),
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
