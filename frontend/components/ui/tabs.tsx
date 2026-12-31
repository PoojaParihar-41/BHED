"use client";

import {
  createContext,
  useCallback,
  useContext,
  useId,
  useMemo,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";

interface TabsContextValue {
  activeValue: string;
  baseId: string;
  setActiveValue: (value: string) => void;
}

interface TabsProps extends HTMLAttributes<HTMLDivElement> {
  value?: string;
  defaultValue: string;
  onValueChange?: (value: string) => void;
  children: ReactNode;
}

const TabsContext = createContext<TabsContextValue | null>(null);

export function Tabs({
  value,
  defaultValue,
  onValueChange,
  className = "",
  children,
  ...props
}: TabsProps) {
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const baseId = useId();
  const activeValue = value ?? uncontrolledValue;
  const setActiveValue = useCallback(
    (nextValue: string) => {
      if (value === undefined) setUncontrolledValue(nextValue);
      onValueChange?.(nextValue);
    },
    [onValueChange, value],
  );
  const context = useMemo(
    () => ({ activeValue, baseId, setActiveValue }),
    [activeValue, baseId, setActiveValue],
  );

  return (
    <TabsContext.Provider value={context}>
      <div className={className} {...props}>
        {children}
      </div>
    </TabsContext.Provider>
  );
}

export function TabsList({
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="tablist"
      className={`flex w-full gap-1 overflow-x-auto border-b border-line ${className}`}
      {...props}
    />
  );
}

interface TabsTriggerProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  value: string;
}

export function TabsTrigger({
  value,
  className = "",
  onClick,
  onKeyDown,
  ...props
}: TabsTriggerProps) {
  const context = useTabsContext();
  const selected = context.activeValue === value;
  const id = getTabId(context.baseId, value);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;

    const tabs = Array.from(
      event.currentTarget
        .closest('[role="tablist"]')
        ?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
    );
    if (tabs.length === 0) return;

    const currentIndex = tabs.indexOf(event.currentTarget);
    const direction =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;

    if (direction !== 0) {
      event.preventDefault();
      const nextTab =
        tabs[(currentIndex + direction + tabs.length) % tabs.length];
      nextTab.focus();
      nextTab.click();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const nextTab = event.key === "Home" ? tabs[0] : tabs[tabs.length - 1];
      nextTab.focus();
      nextTab.click();
    }
  }

  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={selected}
      aria-controls={getPanelId(context.baseId, value)}
      tabIndex={selected ? 0 : -1}
      className={`-mb-px shrink-0 border-b-2 px-4 py-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
        selected
          ? "border-brand text-brand"
          : "border-transparent text-muted hover:text-ink"
      } ${className}`}
      onClick={(event) => {
        context.setActiveValue(value);
        onClick?.(event);
      }}
      onKeyDown={handleKeyDown}
      {...props}
    />
  );
}

interface TabsContentProps extends HTMLAttributes<HTMLDivElement> {
  value: string;
  children: ReactNode;
}

export function TabsContent({
  value,
  className = "",
  children,
  ...props
}: TabsContentProps) {
  const context = useTabsContext();
  const selected = context.activeValue === value;

  return (
    <div
      role="tabpanel"
      id={getPanelId(context.baseId, value)}
      aria-labelledby={getTabId(context.baseId, value)}
      hidden={!selected}
      tabIndex={0}
      className={`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

function useTabsContext(): TabsContextValue {
  const context = useContext(TabsContext);
  if (!context) throw new Error("Tabs components must be inside <Tabs>.");
  return context;
}

function normalizeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "-");
}

function getTabId(baseId: string, value: string): string {
  return `${baseId}-tab-${normalizeId(value)}`;
}

function getPanelId(baseId: string, value: string): string {
  return `${baseId}-panel-${normalizeId(value)}`;
}
