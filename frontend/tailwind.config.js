/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "var(--md-bg-canvas)",
        sidebar: "var(--md-bg-sidebar)",
        surface: "var(--md-bg-surface)",
        "surface-hover": "var(--md-bg-surface-hover)",
        accent: "var(--md-accent)",
        "accent-hover": "var(--md-accent-hover)",
        "accent-soft": "var(--md-accent-soft)",
        "text-primary": "var(--md-text-primary)",
        "text-secondary": "var(--md-text-secondary)",
        "text-muted": "var(--md-text-muted)",
        border: "var(--md-border)",
      },
    },
  },
  plugins: [],
};
