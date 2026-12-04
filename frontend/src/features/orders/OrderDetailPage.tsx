import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Button } from "../../components/ui/Button";
import { ErrorState, LoadingState } from "../../components/ui/States";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { useToast } from "../../components/ui/useToast";
import { isApiError } from "../../lib/api/client";
import { errorMessage } from "../../lib/api/errors";
import { getOrder, queryKeys, retryOrder } from "../../lib/api/resources";
import { canRedispatch, eventDetail, eventLabel, formatTimestamp } from "../../lib/format";
import { centsToDecimal, formatMoney, lineCents } from "../../lib/money";
import { isTerminalStatus, pollInterval, POLL_STOP_MS } from "./polling";

const DISPATCH_COPY: Record<string, string> = {
  failed: "Dispatch failed. The original order remains saved. Retry dispatch without creating a new order.",
  uncertain: "Dispatch is uncertain. The order was saved. Retry is safe and does not create a second order.",
};

export function OrderDetailRoute() {
  const { id = "" } = useParams();
  return <OrderDetailPage key={id} />;
}

export function OrderDetailPage() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const invalidated = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const [retryError, setRetryError] = useState("");
  const [retrying, setRetrying] = useState(false);

  const order = useQuery({
    queryKey: queryKeys.order(id),
    queryFn: ({ signal }) => getOrder(id, signal),
    enabled: Boolean(id),
    refetchInterval: (query) =>
      pollInterval(Date.now() - startedAt, query.state.data?.status, document.hidden),
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const status = order.data?.status;
    if (!isTerminalStatus(status) || invalidated.current) {
      return;
    }
    invalidated.current = true;
    void queryClient.invalidateQueries({ queryKey: ["orders"] });
    void queryClient.invalidateQueries({ queryKey: ["products"] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    void queryClient.invalidateQueries({ queryKey: ["activity"] });
  }, [order.data?.status, queryClient]);

  if (order.isLoading) {
    return <LoadingState label="Loading order" />;
  }
  if (order.isError || !order.data) {
    return <ErrorState message="This order could not be loaded." onRetry={() => void order.refetch()} />;
  }
  const data = order.data;
  const elapsed = now - startedAt;
  const delayed = data.status === "PENDING" && pollInterval(elapsed, data.status, false) === false;
  const dispatchCopy = DISPATCH_COPY[data.dispatch.status];

  function refresh() {
    const stamp = Date.now();
    setStartedAt(stamp);
    setNow(stamp);
    void order.refetch();
  }

  async function redispatch() {
    setRetrying(true);
    setRetryError("");
    try {
      await retryOrder(data.id);
      setStartedAt(Date.now());
      await order.refetch();
      toast("Redispatch requested");
    } catch (cause) {
      if (isApiError(cause) && cause.status === 409) {
        await order.refetch();
      }
      setRetryError(errorMessage(cause, "Redispatch failed."));
    } finally {
      setRetrying(false);
    }
  }

  return (
    <section className="motion-enter space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-tight font-semibold" data-cy="page-title">{data.order_number}</h1>
          <p className="mt-2 text-sm text-muted">{data.customer_name} · {formatTimestamp(data.created_at)}</p>
        </div>
        <div className="flex gap-2">
          <Button data-cy="order-refresh" onClick={refresh}>Refresh</Button>
          <Link to="/orders" className="inline-flex min-h-11 items-center rounded-[8px] border border-line px-4 text-sm">All orders</Link>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <article className="rounded-[12px] border border-line bg-surface p-5">
          <p className="text-sm text-muted">Order status</p>
          <div className="mt-3" data-cy="order-status"><StatusBadge kind="order" value={data.status} /></div>
        </article>
        <article className="rounded-[12px] border border-line bg-surface p-5">
          <p className="text-sm text-muted">Authoritative total</p>
          <p data-cy="authoritative-total" className="mt-3 text-[28px] font-semibold tabular-nums">{formatMoney(data.total_amount)}</p>
        </article>
        <article className="rounded-[12px] border border-line bg-surface p-5">
          <p className="text-sm text-muted">Dispatch status</p>
          <div className="mt-3" data-cy="dispatch-status"><StatusBadge kind="dispatch" value={data.dispatch.status} /></div>
          <p className="mt-2 text-xs text-muted">Attempt {data.dispatch.attempt}. Broker accepted is not an order confirmation.</p>
        </article>
      </div>
      {data.failure_reason ? (
        <p data-cy="order-rejection-reason" role="status" className="rounded-[12px] border border-danger/40 bg-danger/10 p-4 text-sm">
          {data.failure_reason}
        </p>
      ) : null}
      {dispatchCopy ? <p className="rounded-[12px] border border-warning/40 bg-warning/10 p-4 text-sm">{dispatchCopy}</p> : null}
      {delayed ? (
        <div data-cy="order-delayed" className="rounded-[12px] border border-line bg-surface p-4 text-sm">
          <p>Processing is taking longer than a minute. Automatic refresh has stopped. Refresh to watch again, or redispatch if the order is still pending or failed.</p>
          <p className="mt-1 text-xs text-muted">Observed for {Math.round(POLL_STOP_MS / 1000)} seconds.</p>
        </div>
      ) : null}
      {retryError ? <p role="alert" className="text-sm text-danger">{retryError}</p> : null}
      {canRedispatch(data.status) ? (
        <Button data-cy="order-redispatch" variant="primary" disabled={retrying} onClick={() => void redispatch()}>
          Retry dispatch
        </Button>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[1.8fr_1fr]">
        <article className="rounded-[12px] border border-line bg-surface p-5">
          <h2 className="text-base font-semibold">Order items</h2>
          <p className="text-xs text-muted">Price snapshots</p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="text-[11px] tracking-wide text-muted uppercase">
                <tr>
                  <th className="py-2 font-medium">Product</th>
                  <th className="py-2 font-medium">Unit price</th>
                  <th className="py-2 font-medium">Qty</th>
                  <th className="py-2 font-medium">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id} className="border-t border-line">
                    <td className="py-3">
                      <p>{item.name}</p>
                      <p className="text-xs text-muted">{item.sku}</p>
                    </td>
                    <td className="py-3 tabular-nums">{formatMoney(item.unit_price)}</td>
                    <td className="py-3 tabular-nums">{item.quantity}</td>
                    <td className="py-3 tabular-nums">{formatMoney(centsToDecimal(lineCents(item.unit_price, item.quantity)))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
        <article className="rounded-[12px] border border-line bg-surface p-5">
          <h2 className="text-base font-semibold">Processing history</h2>
          <ol data-cy="order-timeline" className="mt-4 space-y-4">
            {data.events.map((event) => (
              <li key={event.id}>
                <p className="text-sm font-medium">{eventLabel(event.event_type)}</p>
                <p className="text-xs text-muted">{eventDetail(event.details) || "No extra detail"}</p>
                <p className="text-xs text-muted">{formatTimestamp(event.created_at)}</p>
              </li>
            ))}
          </ol>
        </article>
      </div>
    </section>
  );
}
