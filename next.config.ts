import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  images: {
    // Solo las caricaturas y las ilustraciones de locales pasan por el
    // optimizador; sin parámetros de búsqueda para no abrir variantes arbitrarias.
    localPatterns: [
      { pathname: "/caricaturas/**", search: "" },
      { pathname: "/ilustraciones-locales/**", search: "" },
    ],
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
