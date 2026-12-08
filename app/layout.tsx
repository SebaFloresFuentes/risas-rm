import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import Analytics from "@/components/analytics/Analytics";
import { Suspense } from "react";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://www.radarrisas.cl"),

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
    title: "RadarRisas | Stand-up y comedia en Santiago",
    description:
      "Encuentra shows de stand-up y comedia en Santiago y la Región Metropolitana. Fechas, locales, precios y entradas.",
  },

  twitter: {
    card: "summary_large_image",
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
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#0d0d15] text-white">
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