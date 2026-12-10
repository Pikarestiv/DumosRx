import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { WEB_APP_URL } from "@/lib/constants";

const inter = localFont({
  src: "./fonts/inter-latin-wght-normal.woff2",
  variable: "--font-sans",
  display: "swap",
  weight: "100 900",
});

const montserrat = localFont({
  src: "./fonts/montserrat-latin-wght-normal.woff2",
  variable: "--font-heading",
  display: "swap",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: {
    default: "DumosRx - NextGen Retail & Store OS",
    template: "%s | DumosRx",
  },
  description:
    "Professional business management system for retail stores. Offline-first, cloud-synced, and built for growth.",
  keywords: [
    "store management",
    "retail OS",
    "offline POS",
    "inventory management",
    "DumosRx",
  ],
  authors: [{ name: "Dumos Technologies" }],
  creator: "Dumos Technologies",
  publisher: "Dumos Technologies",
  openGraph: {
    type: "website",
    locale: "en_US",
    url: WEB_APP_URL,
    title: "DumosRx - NextGen Retail & Store OS",
    description:
      "Professional business management system for retail stores. Offline-first, cloud-synced, and built for growth.",
    siteName: "DumosRx",
    images: [
      {
        url: `${WEB_APP_URL}/web-app-manifest-512x512.png`,
        width: 512,
        height: 512,
        alt: "DumosRx Logo",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "DumosRx - NextGen Retail & Store OS",
    description:
      "Professional business management system for retail stores. Offline-first, cloud-synced, and built for growth.",
    creator: "@dumosrx",
    images: [`${WEB_APP_URL}/web-app-manifest-512x512.png`],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  icons: {
    icon: [
      { url: "/favicon-96x96.png", sizes: "96x96", type: "image/png" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico" },
    ],
    apple: "/apple-touch-icon.png",
  },
  manifest: "/site.webmanifest",
};

import { Providers } from "@/components/providers";
import { PwaRegistrar } from "@/components/pwa-registrar";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${inter.variable} ${montserrat.variable} antialiased`}
        suppressHydrationWarning
      >
        <Providers>{children}</Providers>
        <PwaRegistrar />
      </body>
    </html>
  );
}
