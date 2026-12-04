import { LayoutDashboard, Package, ScrollText, ShoppingCart } from "lucide-react";
import type { ComponentType } from "react";
import { NavLink, Outlet } from "react-router-dom";

const navigation: Array<{
  to: string;
  label: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  end: boolean;
}> = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/products", label: "Products", icon: Package, end: false },
  { to: "/orders", label: "Orders", icon: ShoppingCart, end: false },
  { to: "/activity", label: "Activity", icon: ScrollText, end: false },
];

function NavItems({ className }: { className: string }) {
  return (
    <>
      {navigation.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            `${className} ${isActive ? "bg-blue-600 text-white" : "hover:bg-slate-900 hover:text-white"}`
          }
        >
          <item.icon aria-hidden className="h-4 w-4" />
          {item.label}
        </NavLink>
      ))}
    </>
  );
}

export function AppShell() {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900" data-cy="app-shell">
      <div className="flex min-h-screen flex-col md:flex-row">
        <aside className="bg-slate-950 text-slate-300 md:flex md:w-60 md:shrink-0 md:flex-col">
          <div className="px-5 py-4 text-lg font-semibold text-white md:py-6">commerse-os</div>
          <nav aria-label="Primary" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-0">
            <NavItems className="flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm" />
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
            <p className="text-sm text-slate-500">Back office</p>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
              Local demo
            </span>
          </header>
          <main className="flex-1 px-6 py-8">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}

export function PlaceholderPage({ title, body }: { title: string; body: string }) {
  return (
    <section className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight" data-cy="page-title">
        {title}
      </h1>
      <p className="mt-3 text-slate-600">{body}</p>
    </section>
  );
}
