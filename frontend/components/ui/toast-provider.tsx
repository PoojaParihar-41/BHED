"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Toast } from "@/components/ui/toast";

export type ToastTone = "failure" | "success" | "info";

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone) => void;
}

interface ToastEntry {
  id: number;
  message: string;
  tone: ToastTone;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [activeToast, setActiveToast] = useState<ToastEntry | null>(null);

  const notify = useCallback((message: string, tone: ToastTone = "info") => {
    setActiveToast({ id: Date.now(), message, tone });
  }, []);

  const dismiss = useCallback(() => setActiveToast(null), []);
  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {activeToast && (
        <Toast
          key={activeToast.id}
          message={activeToast.message}
          onDismiss={dismiss}
          tone={activeToast.tone}
        />
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside ToastProvider.");
  }
  return context;
}
