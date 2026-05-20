import type { Config } from "tailwindcss";

export default {
  content: ["./web/index.html", "./web/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Manrope', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        // Brand RACKLOG — naranja vivo (más fuerte)
        brand: {
          50: "#fff7ed",
          100: "#ffedd5",
          200: "#fed7aa",
          300: "#fdba74",
          400: "#fb923c",
          500: "#f97316",
          600: "#ea580c",
          700: "#c2410c",
          800: "#9a3412",
          900: "#7c2d12",
          950: "#431407",
        },
        // Sidebar / chrome — plomo/carbón cálido (suave, no navy)
        ink: {
          800: "#33312f",
          900: "#272624",
          950: "#1c1b19",
        },
        // Plomo pastel para superficies/acentos neutros
        plomo: {
          50: "#f6f6f5",
          100: "#ecebe9",
          200: "#dad8d4",
          300: "#bdbab3",
          400: "#9a9690",
          500: "#7c7872",
          600: "#615e59",
          700: "#4e4b47",
          800: "#3a3a3a",
          900: "#2b2b2b",
        },
        // Legacy aliases
        racklog: "#3A3A3A",
        afd: "#C00000",
      },
      boxShadow: {
        card: "0 1px 2px 0 rgb(58 58 58 / 0.04), 0 1px 3px 0 rgb(58 58 58 / 0.06)",
        elevated: "0 4px 16px -4px rgb(58 58 58 / 0.10), 0 2px 6px -2px rgb(58 58 58 / 0.06)",
        glow: "0 0 0 1px rgb(249 115 22 / 0.16), 0 8px 24px -8px rgb(249 115 22 / 0.40)",
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.125rem",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "scale-in": {
          "0%": { opacity: "0", transform: "scale(0.96)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
        "slide-in": {
          "0%": { opacity: "0", transform: "translateX(16px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.45s cubic-bezier(0.16, 1, 0.3, 1) both",
        "fade-in": "fade-in 0.4s ease both",
        "scale-in": "scale-in 0.3s cubic-bezier(0.16, 1, 0.3, 1) both",
        "slide-in": "slide-in 0.3s cubic-bezier(0.16, 1, 0.3, 1) both",
      },
    },
  },
  plugins: [],
} satisfies Config;
