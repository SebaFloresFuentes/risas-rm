import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Radar Risas",
    short_name: "Radar Risas",
    description: "Stand-up y comedia en Santiago y la Región Metropolitana.",
    start_url: "/",
    display: "browser",
    background_color: "#111111",
    theme_color: "#151515",
    lang: "es-CL",
    icons: [
      { src: "/brand/favicon/android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/favicon/android-chrome-512x512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
