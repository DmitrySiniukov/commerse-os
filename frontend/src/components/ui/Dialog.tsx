import { useLayoutEffect, useRef, type ReactNode } from "react";

export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!open || !node) {
      return;
    }
    if (!node.open) {
      node.showModal();
    }
    function onCancel(event: Event) {
      event.preventDefault();
      onClose();
    }
    node.addEventListener("cancel", onCancel);
    return () => node.removeEventListener("cancel", onCancel);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <dialog ref={ref} aria-labelledby="dialog-title" className="w-full max-w-lg">
      <div className="max-h-[80vh] overflow-y-auto p-6">
        <h2 id="dialog-title" className="text-base font-semibold" tabIndex={-1}>
          {title}
        </h2>
        <div className="mt-4">{children}</div>
      </div>
    </dialog>
  );
}
