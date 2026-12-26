"use client";

import {
  useEffect,
  useId,
  useRef,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";

export interface OverlayProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}

export function DialogFrame({
  open,
  title,
  onClose,
  children,
  className = "",
  placement,
}: OverlayProps & { placement: "center" | "right" }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }

    return () => {
      if (dialog.open) dialog.close();
      previousFocusRef.current?.focus();
    };
  }, [open]);

  function closeFromBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  const frameClass =
    placement === "center"
      ? "m-auto max-h-[90vh] w-[min(92vw,42rem)]"
      : "ml-auto h-full max-h-none w-[min(92vw,30rem)]";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={closeFromBackdrop}
      className={`fixed inset-0 border-0 bg-transparent p-4 text-ink backdrop:bg-black/45 ${frameClass} ${className}`}
    >
      <section
        className={`max-h-[inherit] overflow-y-auto border border-line bg-surface p-5 shadow-glow sm:p-7 ${
          placement === "center"
            ? "rounded-card"
            : "ml-auto h-[calc(100dvh-2rem)] rounded-card"
        }`}
      >
        <header className="mb-5 flex items-start justify-between gap-4 border-b border-line pb-4">
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="Close dialog"
          >
            ×
          </Button>
        </header>
        {children}
      </section>
    </dialog>
  );
}
