"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

type ToastProps = {
  message: string;
  onDismiss: () => void;
  tone?: "failure" | "success" | "info";
};

const styles = {
  failure: "border-failure/40 bg-failure/10 text-failure",
  success: "border-verified/40 bg-verified/10 text-verified",
  info: "border-brand/40 bg-brand-soft text-brand",
};

export function Toast({ message, onDismiss, tone = "info" }: ToastProps) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 5000);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);

  return (
    <div
      role="alert"
      className={`fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-4 rounded-xl border p-4 shadow-xl ${styles[tone]}`}
    >
      <p className="text-sm">{message}</p>
      <Button
        variant="ghost"
        size="sm"
        onClick={onDismiss}
        aria-label="Dismiss notification"
      >
        Dismiss
      </Button>
    </div>
  );
}
