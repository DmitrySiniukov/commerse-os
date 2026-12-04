import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useSearchParams } from "react-router-dom";

import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { controlClass, Field } from "../../components/ui/Field";
import { Pagination } from "../../components/ui/Pagination";
import { EmptyState, ErrorState, LoadingState } from "../../components/ui/States";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { useToast } from "../../components/ui/useToast";
import { errorMessage } from "../../lib/api/errors";
import {
  adjustInventory,
  archiveProduct,
  createProduct,
  listCategories,
  listMovements,
  listProducts,
  queryKeys,
  updateProduct,
} from "../../lib/api/resources";
import type { Product, ProductQuery } from "../../lib/api/types";
import { formatTimestamp } from "../../lib/format";
import { formatMoney } from "../../lib/money";

function readQuery(params: URLSearchParams): ProductQuery {
  return {
    page: Number(params.get("page") ?? "1") || 1,
    search: params.get("search") ?? "",
    category: params.get("category") ?? "",
    stockStatus: params.get("stock_status") ?? "",
    includeArchived: params.get("include_archived") === "true",
    sort: params.get("sort") ?? "name",
    direction: params.get("direction") ?? "asc",
  };
}

export function ProductsPage() {
  const [params, setParams] = useSearchParams();
  const query = readQuery(params);
  const [searchDraft, setSearchDraft] = useState(query.search);
  const writtenSearch = useRef(query.search);
  const [dialog, setDialog] = useState<"create" | "edit" | "stock" | "history" | "archive" | null>(null);
  const [selected, setSelected] = useState<Product | null>(null);
  const queryClient = useQueryClient();
  const toast = useToast();

  useEffect(() => {
    if (query.search !== writtenSearch.current) {
      writtenSearch.current = query.search;
      setSearchDraft(query.search);
    }
  }, [query.search]);

  useEffect(() => {
    if (searchDraft === query.search) {
      return;
    }
    const handle = window.setTimeout(() => {
      writtenSearch.current = searchDraft;
      const next = new URLSearchParams(params);
      if (searchDraft) {
        next.set("search", searchDraft);
      } else {
        next.delete("search");
      }
      next.delete("page");
      setParams(next);
    }, 300);
    return () => window.clearTimeout(handle);
  }, [params, query.search, searchDraft, setParams]);

  const products = useQuery({
    queryKey: queryKeys.products(query),
    queryFn: ({ signal }) => listProducts(query, signal),
  });
  const categories = useQuery({
    queryKey: queryKeys.categories,
    queryFn: ({ signal }) => listCategories(signal),
  });

  function update(partial: Partial<ProductQuery>) {
    const next = new URLSearchParams(params);
    const merged = { ...query, ...partial };
    const write = (key: string, value: string) => {
      if (value) next.set(key, value);
      else next.delete(key);
    };
    write("search", merged.search);
    write("category", merged.category);
    write("stock_status", merged.stockStatus);
    write("sort", merged.sort === "name" ? "" : merged.sort);
    write("direction", merged.direction === "asc" ? "" : merged.direction);
    if (merged.includeArchived) next.set("include_archived", "true");
    else next.delete("include_archived");
    if (merged.page > 1) next.set("page", String(merged.page));
    else next.delete("page");
    setParams(next);
  }

  function refreshCatalog() {
    void queryClient.invalidateQueries({ queryKey: ["products"] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.categories });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
  }

  return (
    <section className="motion-enter space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-tight font-semibold" data-cy="page-title">Products</h1>
          <p className="mt-2 text-sm text-muted">Manage the catalog, prices, and available inventory.</p>
        </div>
        <Button data-cy="product-add" variant="primary" onClick={() => { setSelected(null); setDialog("create"); }}>
          Add product
        </Button>
      </div>
      <div className="rounded-[12px] border border-line bg-surface">
        <div className="flex flex-wrap gap-2 border-b border-line p-4">
          <input
            data-cy="product-search"
            className={`${controlClass} min-w-56 flex-1`}
            value={searchDraft}
            placeholder="Search name or SKU"
            aria-label="Search name or SKU"
            onChange={(event) => setSearchDraft(event.target.value)}
          />
          <select className={controlClass} aria-label="Category" value={query.category} onChange={(event) => update({ category: event.target.value, page: 1 })}>
            <option value="">All categories</option>
            {(categories.data ?? []).map((category) => (
              <option key={category} value={category}>{category}</option>
            ))}
          </select>
          <select className={controlClass} aria-label="Stock status" value={query.stockStatus} onChange={(event) => update({ stockStatus: event.target.value, page: 1 })}>
            <option value="">All stock states</option>
            <option value="in_stock">In stock</option>
            <option value="low_stock">Low stock</option>
            <option value="out_of_stock">Out of stock</option>
          </select>
          <select
            className={controlClass}
            aria-label="Sort"
            value={`${query.sort}:${query.direction}`}
            onChange={(event) => {
              const [sort, direction] = event.target.value.split(":");
              update({ sort, direction, page: 1 });
            }}
          >
            <option value="name:asc">Sort: name</option>
            <option value="price:asc">Sort: price</option>
            <option value="stock_quantity:asc">Sort: stock</option>
            <option value="created_at:desc">Sort: newest</option>
          </select>
          <label className="flex min-h-11 items-center gap-2 px-2 text-sm text-muted">
            <input
              type="checkbox"
              checked={query.includeArchived}
              onChange={(event) => update({ includeArchived: event.target.checked, page: 1 })}
            />
            Archived
          </label>
        </div>
        {products.isLoading ? <div className="p-4"><LoadingState label="Loading products" /></div> : null}
        {products.isError ? (
          <div className="p-4"><ErrorState message="The catalog could not be loaded." onRetry={() => void products.refetch()} /></div>
        ) : null}
        {products.data && products.data.items.length === 0 ? (
          <div className="p-4"><EmptyState title="No products" body="No products match these filters." /></div>
        ) : null}
        {products.data && products.data.items.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-[11px] tracking-wide text-muted uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">Product</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Unit price</th>
                  <th className="px-4 py-3 font-medium">Stock</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.data.items.map((product) => (
                  <tr key={product.id} className="border-t border-line">
                    <td className="px-4 py-3">
                      <p className="font-medium">{product.name}</p>
                      <p className="text-xs text-muted">{product.sku}</p>
                    </td>
                    <td className="px-4 py-3 text-muted">{product.category}</td>
                    <td className="px-4 py-3 tabular-nums">{formatMoney(product.price)}</td>
                    <td className="px-4 py-3 tabular-nums">{product.stock_quantity}</td>
                    <td className="px-4 py-3">
                      {product.is_active ? (
                        <StatusBadge kind="stock" value={product.stock_status} />
                      ) : (
                        <StatusBadge kind="stock" value="archived" />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <Button onClick={() => { setSelected(product); setDialog("edit"); }}>Edit</Button>
                        <Button data-cy="product-stock-adjust" onClick={() => { setSelected(product); setDialog("stock"); }}>Stock</Button>
                        <Button data-cy="inventory-history" onClick={() => { setSelected(product); setDialog("history"); }}>History</Button>
                        {product.is_active ? (
                          <Button onClick={() => { setSelected(product); setDialog("archive"); }}>Archive</Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {products.data ? (
          <Pagination
            page={products.data.page}
            pageSize={products.data.page_size}
            total={products.data.total}
            onPage={(page) => update({ page })}
          />
        ) : null}
      </div>
      <ProductFormDialog
        open={dialog === "create" || dialog === "edit"}
        product={dialog === "edit" ? selected : null}
        onClose={() => setDialog(null)}
        onSaved={(message) => {
          setDialog(null);
          refreshCatalog();
          toast(message);
        }}
      />
      <StockDialog
        open={dialog === "stock"}
        product={selected}
        onClose={() => setDialog(null)}
        onSaved={() => {
          setDialog(null);
          refreshCatalog();
          toast("Stock updated");
        }}
      />
      <HistoryDialog open={dialog === "history"} product={selected} onClose={() => setDialog(null)} />
      <ArchiveDialog
        open={dialog === "archive"}
        product={selected}
        onClose={() => setDialog(null)}
        onArchived={() => {
          setDialog(null);
          refreshCatalog();
          toast("Product archived");
        }}
      />
    </section>
  );
}

const productSchema = z.object({
  sku: z.string().trim().min(2, "SKU must be at least 2 characters.").max(64),
  name: z.string().trim().min(1, "Name is required.").max(200),
  category: z.string().trim().min(1, "Category is required.").max(80),
  price: z.string().regex(/^\d+(\.\d{1,2})?$/, "Use a price with up to two decimal places."),
  stock_quantity: z.number().int().min(0, "Opening stock cannot be negative."),
});

type ProductFormValues = z.infer<typeof productSchema>;

function ProductFormDialog({
  open,
  product,
  onClose,
  onSaved,
}: {
  open: boolean;
  product: Product | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  return (
    <Dialog open={open} title={product ? "Edit product" : "Add product"} onClose={onClose}>
      {open ? (
        <ProductForm
          key={product?.id ?? "create"}
          product={product}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : null}
    </Dialog>
  );
}

function ProductForm({
  product,
  onClose,
  onSaved,
}: {
  product: Product | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [error, setError] = useState("");
  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      sku: product?.sku ?? "",
      name: product?.name ?? "",
      category: product?.category ?? "",
      price: product?.price ?? "",
      stock_quantity: 0,
    },
  });
  const mutation = useMutation({
    mutationFn: (values: ProductFormValues) => {
      if (product) {
        return updateProduct(product.id, {
          sku: values.sku,
          name: values.name,
          category: values.category,
          price: values.price,
        });
      }
      return createProduct(values);
    },
    onSuccess: () => onSaved(product ? "Product updated" : "Product created"),
    onError: (cause) => setError(errorMessage(cause, "The product could not be saved.")),
  });

  return (
    <form className="space-y-4" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
      <Field label="SKU" hint="The server stores SKUs in uppercase." error={form.formState.errors.sku?.message}>
        <input data-cy="product-sku" className={controlClass} {...form.register("sku")} />
      </Field>
      <Field label="Name" error={form.formState.errors.name?.message}>
        <input data-cy="product-name" className={controlClass} {...form.register("name")} />
      </Field>
      <Field label="Category" error={form.formState.errors.category?.message}>
        <input className={controlClass} {...form.register("category")} />
      </Field>
      <Field label="Price" hint="Decimal amount, for example 12.50." error={form.formState.errors.price?.message}>
        <input className={controlClass} inputMode="decimal" {...form.register("price")} />
      </Field>
      {product ? null : (
        <Field label="Opening stock" error={form.formState.errors.stock_quantity?.message}>
          <input className={controlClass} type="number" min={0} {...form.register("stock_quantity", { valueAsNumber: true })} />
        </Field>
      )}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button data-cy="product-save" variant="primary" type="submit" disabled={mutation.isPending}>
          Save
        </Button>
      </div>
    </form>
  );
}

const stockSaves = new Set<string>();

function StockDialog({
  open,
  product,
  onClose,
  onSaved,
}: {
  open: boolean;
  product: Product | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={open} title="Adjust stock" onClose={onClose}>
      {product ? (
        <StockForm key={product.id} product={product} onClose={onClose} onSaved={onSaved} />
      ) : null}
    </Dialog>
  );
}

function StockForm({
  product,
  onClose,
  onSaved,
}: {
  product: Product;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [delta, setDelta] = useState("1");
  const [reason, setReason] = useState("received");
  const [error, setError] = useState("");
  const parsed = Number(delta);
  const estimate = Number.isInteger(parsed) ? product.stock_quantity + parsed : null;
  const mutation = useMutation({
    mutationFn: () => adjustInventory(product.id, parsed, reason),
    onSuccess: () => {
      stockSaves.delete(product.id);
      onSaved();
    },
    onError: (cause) => {
      stockSaves.delete(product.id);
      setError(errorMessage(cause, "The adjustment was not saved."));
    },
  });

  return (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (stockSaves.has(product.id)) {
              return;
            }
            stockSaves.add(product.id);
            setError("");
            mutation.mutate();
          }}
        >
          <p className="text-sm text-muted">
            Current stock for {product.name} is {product.stock_quantity}. The movement is recorded as manual_adjustment.
          </p>
          <Field label="Quantity change" hint="Use a non-zero signed integer. Negative values remove stock.">
            <input className={controlClass} value={delta} required onChange={(event) => setDelta(event.target.value)} />
          </Field>
          <Field label="Reason" hint="Required by the API. The stored movement reason is always manual_adjustment.">
            <input className={controlClass} value={reason} required onChange={(event) => setReason(event.target.value)} />
          </Field>
          <p className="text-sm">Estimated stock after save: {estimate ?? "—"}</p>
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" type="submit" disabled={mutation.isPending || !Number.isInteger(parsed) || parsed === 0}>
              Save adjustment
            </Button>
          </div>
        </form>
  );
}

function HistoryDialog({ open, product, onClose }: { open: boolean; product: Product | null; onClose: () => void }) {
  const movements = useQuery({
    queryKey: queryKeys.movements(product?.id ?? "none"),
    queryFn: ({ signal }) => listMovements(product?.id ?? "", signal),
    enabled: open && Boolean(product),
  });
  return (
    <Dialog open={open} title="Inventory history" onClose={onClose}>
      {movements.isLoading ? <LoadingState label="Loading movements" /> : null}
      {movements.isError ? <ErrorState message="Movements could not be loaded." onRetry={() => void movements.refetch()} /> : null}
      {movements.data && movements.data.items.length === 0 ? <p className="text-sm text-muted">No movements yet.</p> : null}
      <ul className="space-y-3">
        {movements.data?.items.map((movement) => (
          <li key={movement.id} className="border-b border-line pb-3 text-sm">
            <p className="tabular-nums">{movement.quantity_delta > 0 ? `+${movement.quantity_delta}` : movement.quantity_delta}</p>
            <p className="text-muted">{movement.reason}</p>
            <p className="text-xs text-muted">{formatTimestamp(movement.created_at)}</p>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-end">
        <Button onClick={onClose}>Close history</Button>
      </div>
    </Dialog>
  );
}

function ArchiveDialog({
  open,
  product,
  onClose,
  onArchived,
}: {
  open: boolean;
  product: Product | null;
  onClose: () => void;
  onArchived: () => void;
}) {
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: () => archiveProduct(product?.id ?? ""),
    onSuccess: onArchived,
    onError: (cause) => setError(errorMessage(cause, "The product could not be archived.")),
  });
  return (
    <Dialog open={open} title="Archive product" onClose={onClose}>
      <p className="text-sm text-muted">Archived products stay in history and cannot be ordered. This does not delete the product.</p>
      {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="danger" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
          Archive {product?.sku}
        </Button>
      </div>
    </Dialog>
  );
}
