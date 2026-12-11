import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { sidebarScript } from "@/lib/sidebar-state";
import { THEME_COLORS, themeScript } from "@/lib/theme";
import "./globals.css";

// Downloaded when the app is built and served by the app itself.
const outfit = Outfit({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  display: "swap",
  variable: "--font-outfit",
});

export const metadata: Metadata = {
  title: "eRecall",
  description: "A memory-first chat assistant.",
};

// The page reaches under the notch and home bar and keeps its content inside
// the safe areas. On phones the on-screen keyboard shrinks the page, so the
// message box stays above it. The bar colour follows the theme.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // The scripts in <head> set data-theme, and data-sidebar once a choice is
    // saved, before the first paint, so React is told to accept the attributes
    // it finds. Dark is the default.
    <html
      lang="en"
      data-theme="dark"
      className={`${outfit.variable} antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: sidebarScript }} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
