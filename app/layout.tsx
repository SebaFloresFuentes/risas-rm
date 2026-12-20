import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import Analytics from "@/components/analytics/Analytics";
import { Suspense } from "react";
import { THEME_INIT_SCRIPT } from "@/components/theme/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#151515" },
  ],
};

const OG_IMAGE = {
  url: "/brand/redes/og-radar-risas-1200x630.png",
  width: 1200,
  height: 630,
  alt: "Radar Risas — stand-up y comedia en Santiago",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://www.radarrisas.cl"),

  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/brand/favicon/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/brand/favicon/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/favicon/favicon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/brand/favicon/apple-touch-icon.png", sizes: "180x180" }],
  },

  verification: {
    google: "JKxv2WFj_WvtNGh3Y3UJCxu0QsG_xx7krsqaHEoA4_A",
  },

  title: {
    default: "RadarRisas | Stand-up y comedia en Santiago",
    template: "%s | RadarRisas",
  },

  description:
    "Descubre shows de stand-up y comedia en Santiago y la Región Metropolitana. Revisa fechas, locales, precios y dónde comprar entradas.",

  keywords: [
    "stand up Santiago",
    "stand up Chile",
    "comedia Santiago",
    "comedia Chile",
    "shows de comedia",
    "humor Santiago",
    "humoristas chilenos",
    "comediante Santiago",
    "cartelera stand up",
    "eventos Santiago",
    "RadarRisas",
  ],

  authors: [{ name: "RadarRisas" }],
  creator: "RadarRisas",
  publisher: "RadarRisas",
  category: "entertainment",

  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },

  openGraph: {
    type: "website",
    locale: "es_CL",
    siteName: "RadarRisas",
    images: [OG_IMAGE],
    title: "RadarRisas | Stand-up y comedia en Santiago",
    description:
      "Encuentra shows de stand-up y comedia en Santiago y la Región Metropolitana. Fechas, locales, precios y entradas.",
  },

  twitter: {
    card: "summary_large_image",
    images: [OG_IMAGE.url],
    title: "RadarRisas | Stand-up y comedia en Santiago",
    description:
      "Encuentra shows de stand-up y comedia en Santiago y la Región Metropolitana.",
  },

  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-CL"
      data-theme="dark"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {/* Fija el tema antes del primer pintado para evitar parpadeos. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full bg-canvas text-foreground">
        <div className="flex min-h-screen flex-col">
          <Header />

          <div className="flex-1">
            {children}
          </div>

          <Footer />
        </div>

        {/* GA4 del MVP: inerte sin NEXT_PUBLIC_GA_MEASUREMENT_ID y sin consentimiento. */}
        <Suspense fallback={null}>
          <Analytics />
        </Suspense>
      </body>
    </html>
  );
}