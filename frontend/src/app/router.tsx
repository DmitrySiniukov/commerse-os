import { createBrowserRouter } from "react-router-dom";

import { AppShell } from "../components/layout/AppShell";
import { ActivityPage } from "../features/activity/ActivityPage";
import { DashboardPage } from "../features/dashboard/DashboardPage";
import { NotFoundPage } from "../features/NotFoundPage";
import { CreateOrderPage } from "../features/orders/CreateOrderPage";
import { OrderDetailRoute } from "../features/orders/OrderDetailPage";
import { OrdersPage } from "../features/orders/OrdersPage";
import { ProductsPage } from "../features/products/ProductsPage";

export const routes = [
  {
    element: <AppShell />,
    children: [
      { path: "/", element: <DashboardPage /> },
      { path: "/products", element: <ProductsPage /> },
      { path: "/orders", element: <OrdersPage /> },
      { path: "/orders/new", element: <CreateOrderPage /> },
      { path: "/orders/:id", element: <OrderDetailRoute /> },
      { path: "/activity", element: <ActivityPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
