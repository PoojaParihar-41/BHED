import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "rgb(var(--color-canvas-rgb) / <alpha-value>)",
        surface: "rgb(var(--color-surface-rgb) / <alpha-value>)",
        elevated: "rgb(var(--color-elevated-rgb) / <alpha-value>)",
        line: "rgb(var(--color-line-rgb) / <alpha-value>)",
        ink: "rgb(var(--color-ink-rgb) / <alpha-value>)",
        muted: "rgb(var(--color-muted-rgb) / <alpha-value>)",
        brand: {
          DEFAULT: "rgb(var(--color-brand-rgb) / <alpha-value>)",
          soft: "rgb(var(--color-brand-soft-rgb) / <alpha-value>)",
        },
        "on-brand": "var(--color-on-brand)",
        "on-failure": "var(--color-on-failure)",
        verified: "rgb(var(--color-verified-rgb) / <alpha-value>)",
        failure: "rgb(var(--color-failure-rgb) / <alpha-value>)",
        warning: "rgb(var(--color-warning-rgb) / <alpha-value>)",
      },
      textColor: {
        brand: "rgb(var(--color-brand-text-rgb) / <alpha-value>)",
      },
      fontFamily: {
        sans: [
          "var(--font-display)",
          "Noto Sans Devanagari",
          "Nirmala UI",
          "ui-sans-serif",
          "system-ui",
          "sans-serif",
        ],
      },
      borderRadius: {
        card: "1.125rem",
      },
      boxShadow: {
        glow: "0 16px 38px rgb(35 27 17 / 8%), 0 2px 8px rgb(35 27 17 / 4%)",
      },
    },
  },
  plugins: [],
};

export default config;
