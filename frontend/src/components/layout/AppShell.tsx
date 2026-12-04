import { LayoutDashboard, Menu, Package, ScrollText, ShoppingCart, X } from "lucide-react";
import { useEffect, useState, type ComponentType } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";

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

const titles: Record<string, string> = {
  "/": "Overview",
  "/products": "Products",
  "/orders": "Orders",
  "/orders/new": "Create order",
  "/activity": "Activity",
};

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <svg aria-hidden viewBox="0 0 48 48" className="h-9 w-9">
        <rect width="48" height="48" rx="12" fill="#2563eb" />
        <g fill="none" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round">
          <path d="m24 8 13 7.5v15L24 38l-13-7.5v-15Z" />
          <path d="m11 15.5 13 7.5 13-7.5M24 23v15M17 12l13 7.5" />
        </g>
      </svg>
      <div>
        <p className="text-sm font-semibold tracking-tight text-white">commerse-os</p>
        <p className="text-[11px] tracking-wide text-muted uppercase">Operations workspace</p>
      </div>
    </div>
  );
}

function NavItems({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <>
      {navigation.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex min-h-11 items-center gap-3 rounded-[8px] px-3 text-sm ${
              isActive ? "bg-primary text-white" : "text-muted hover:bg-raised hover:text-white"
            }`
          }
        >
          {({ isActive }) => (
            <>
              <item.icon aria-hidden className="h-4 w-4" />
              <span aria-current={isActive ? "page" : undefined}>{item.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </>
  );
}

export function AppShell() {
  const location = useLocation();
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const open = menuPath === location.pathname;
  const title = location.pathname.startsWith("/orders/")
    ? location.pathname === "/orders/new"
      ? "Create order"
      : "Order details"
    : (titles[location.pathname] ?? "Not found");

  useEffect(() => {
    const heading = document.querySelector("h1");
    if (heading instanceof HTMLElement) {
      heading.setAttribute("tabindex", "-1");
      heading.focus();
    }
  }, [location.pathname]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuPath(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="min-h-screen bg-canvas text-ink" data-cy="app-shell">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-line bg-shell px-4 py-6 min-[1100px]:flex">
        <Brand />
        <p className="mt-8 px-3 text-[11px] tracking-wide text-muted uppercase">Workspace</p>
        <nav aria-label="Primary" data-cy="main-nav" className="mt-3 flex flex-col gap-1">
          <NavItems />
        </nav>
        <div className="mt-auto rounded-[12px] border border-line px-3 py-3 text-xs text-muted">
          <p className="font-medium text-ink">Demo workspace</p>
          <p className="mt-1">Local demonstration. Do not expose this stack to the public internet.</p>
        </div>
      </aside>
      {open ? (
        <div className="fixed inset-0 z-40 min-[1100px]:hidden">
          <button className="absolute inset-0 bg-black/60" aria-label="Close navigation" onClick={() => setMenuPath(null)} />
          <div className="motion-enter absolute inset-y-0 left-0 flex w-72 flex-col bg-shell p-4" data-cy="mobile-nav">
            <div className="flex items-center justify-between">
              <Brand />
              <button className="min-h-11 min-w-11 text-muted" aria-label="Close menu" onClick={() => setMenuPath(null)}>
                <X className="mx-auto h-5 w-5" />
              </button>
            </div>
            <nav aria-label="Primary" className="mt-6 flex flex-col gap-1">
              <NavItems onNavigate={() => setMenuPath(null)} />
            </nav>
          </div>
        </div>
      ) : null}
      <div className="min-[1100px]:pl-60">
        <header className="flex h-14 items-center justify-between border-b border-line px-4 min-[1100px]:h-[68px] min-[1100px]:px-8">
          <div className="flex items-center gap-3">
            <button
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[8px] border border-line min-[1100px]:hidden"
              aria-label="Open menu"
              data-cy="mobile-nav"
              onClick={() => setMenuPath(location.pathname)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="text-sm text-muted">Workspace / {title}</p>
          </div>
          <span className="rounded-full border border-warning/30 bg-warning/10 px-3 py-1 text-xs text-warning">
            Local demo
          </span>
        </header>
        <main className="px-4 py-6 min-[768px]:px-6 min-[1100px]:px-8">
          <div className="mx-auto max-w-[1550px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
