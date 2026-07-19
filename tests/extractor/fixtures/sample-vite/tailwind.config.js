/** Sample Vite repo fixture — Tailwind config (WVL-38 extractor tests). */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    colors: {
      brand: { DEFAULT: "#161616", primary: "#0f62fe" },
      white: "#ffffff",
    },
    spacing: {
      4: "16px",
      md: "1rem",
      xs: "0.25rem",
    },
    fontFamily: {
      sans: ["Inter", "sans-serif"],
    },
    fontSize: {
      base: ["1rem", { lineHeight: "1.5rem", fontWeight: "400" }],
      lg: ["1.25rem", { lineHeight: "1.75" }],
      badge: "0.75rem",
    },
    extend: {
      colors: { accent: "#ff5f00" },
    },
  },
};
