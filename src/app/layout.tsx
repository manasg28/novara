import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Toaster } from "@/components/ui/sonner";
import { AppShell } from "@/components/layout/app-shell";
import "./globals.css";

// Self-hosted variable fonts (latin subset) — the build no longer depends on
// Google Fonts at all. Inter carries the UI; Inter Tight is the display voice
// of NOVARA (keynote headlines, view titles, the wordmark).
const inter = localFont({
  src: "../fonts/inter-var.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
});

const interTight = localFont({
  src: "../fonts/inter-tight-var.woff2",
  variable: "--font-inter-tight",
  weight: "100 900",
  display: "swap",
});

const geistMono = localFont({
  src: "../fonts/geist-mono-var.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  // D99/D162 — metadataBase: crawlers (WhatsApp, X, Telegram, iMessage) demand
  // ABSOLUTE og:image URLs. Without it Next resolves relative paths against
  // an unstable fallback and link previews render card-less when the owner
  // shares NOVARA. NEXT_PUBLIC_SITE_URL is the canonical share origin (see
  // .env.example); the literal preview origin below is a PREVIEW-ONLY
  // fallback so this sandbox's unfurls stay absolute even without env.
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ??
      "https://preview-chat-9c91a3ae-2b4f-4e42-87ca-37a61add471f.space-z.ai"
  ),
  title: {
    default: "NOVARA — Every song. One instrument.",
    template: "%s · NOVARA",
  },
  description:
    "NOVARA is a rights-aware music platform: search every connected source at once, play the best available version — full-length, up to 320kbps.",
  applicationName: "NOVARA",
  keywords: ["music", "streaming", "discovery", "independent artists", "NOVARA"],
  authors: [{ name: "NOVARA" }],
  // D99 — THE SHARE CARD: when the owner drops a NOVARA link into WhatsApp,
  // X or Messages, the recipient sees the authored brand card, not a bare
  // URL. Artwork: public/og-cover.png (1200x630, NOVARA noir lockup).
  openGraph: {
    type: "website",
    url: "/",
    siteName: "NOVARA",
    title: "NOVARA — Every song. One instrument.",
    description:
      "Search every connected source at once, play the best available version — full-length, up to 320kbps.",
    images: [
      {
        url: "/og-cover.png",
        width: 1200,
        height: 630,
        alt: "NOVARA — Every song. One instrument.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "NOVARA — Every song. One instrument.",
    description:
      "Rights-aware streaming: every source, the best version, full-length.",
    images: ["/og-cover.png"],
  },
  appleWebApp: {
    // Add to Home Screen: launches full-bleed (standalone), labeled "NOVARA",
    // with the authored apple-touch-icon (src/app/apple-icon.png → /apple-icon).
    capable: true,
    title: "NOVARA",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  // viewport-fit=cover lets env(safe-area-inset-*) resolve on notched
  // devices — the dock and the mini player honor them; without it, iOS
  // Safari reports 0 and the controls sit under the home indicator.
  viewportFit: "cover",
};

// Pre-paint theme bootstrap: stored preference wins, then system, then the
// NOVARA warm-white default. Runs before first paint — no flash. The
// interface theme is FIXED to Noir now (the brand-preset picker left at the
// owner's request), and :root is the PLATINUM pair (#ffffff fill / #0a0a0a
// ink — D185: this comment previously lied that :root is red; it has been
// platinum since the D184 identity law) — skipping the data-uit stamp would
// boot every page unthemed (the theme-fix mandate).
// THE STEP-7 MANDATE (item 3): the same script ALSO setProperty's the exact
// hex family (--tint / --tint-hover / --tint-ink) straight onto
// documentElement.style — inline styles outrank stylesheet blocks, so the
// accent is pinned from the FIRST frame on EVERY page. The table below is
// the STRING TWIN of UI_THEMES in src/lib/ui-theme.ts (noir only) —
// [darkTint, darkHover, darkInk, lightTint, lightHover, lightInk]. Runtime
// light/dark switches re-stamp through ui-theme.ts's syncInlineTint.
const themeBootstrap = `try{var t=localStorage.getItem("novara.theme");var d=window.matchMedia("(prefers-color-scheme: dark)").matches;var m=(t==="dark"||t==="light")?t:(d?"dark":"light");var el=document.documentElement;el.classList.toggle("dark",m==="dark");el.classList.toggle("light",m==="light");el.setAttribute("data-uit","noir");var c=["#ffffff","#ffffff","#0a0a0a","#0a0a0a","#2a2a2a","#ffffff"],L=(m==="light")?3:0;el.style.setProperty("--tint",c[L]);el.style.setProperty("--tint-hover",c[L+1]);el.style.setProperty("--tint-ink",c[L+2]);}catch(e){}try{window.addEventListener("unhandledrejection",function(ev){var r=ev&&ev.reason;console.error("[novara] unhandled rejection",r instanceof Error?r.stack||r.message:String(r));});window.addEventListener("error",function(ev){if(ev&&ev.message&&!/ResizeObserver loop/.test(ev.message))console.error("[novara] window error",ev.message,ev.filename?ev.filename+":"+ev.lineno:"");});}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
        {/* TASK 21 (D2): Next 16 no longer emits the deprecated
            apple-mobile-web-app-capable meta (verified: the string is absent
            from next/dist) and delegates iOS standalone to the web app
            manifest. iOS ≥ 17 reads the manifest; older iOS builds still
            require this meta, so it is declared explicitly here. Ignored
            where unsupported — harmless duplication, missing it silently
            downgrades Add to Home Screen to an in-browser bookmark. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        {/* THE PWA COLD-Launch LAW: iOS home-screen web apps show WHITE during
            launch unless per-device apple-touch-startup-image links exist —
            and an aspect-mismatched image gets letterboxed into bands (the
            owner's screenshots). These render the boot veil (dot · NOVARA ·
            tagline on --stage-veil #0b0b0c) at every supported iPhone point
            size, so the first frame of a PWA launch is the brand, full-bleed.
            Regenerate with: node scripts/gen-splash.cjs */}
        <link rel="apple-touch-startup-image" media="(device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3)" href="/apple-splash/1320x2868.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3)" href="/apple-splash/1290x2796.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3)" href="/apple-splash/1284x2778.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 402px) and (device-height: 874px) and (-webkit-device-pixel-ratio: 3)" href="/apple-splash/1206x2622.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3)" href="/apple-splash/1179x2556.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3)" href="/apple-splash/1170x2532.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3)" href="/apple-splash/1125x2436.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2)" href="/apple-splash/750x1334.png" />
        {/* P5a (D49): warm the browser's sockets to the artwork origins the
            client itself dials. The proxy serves the primary tiers
            same-origin, but the client-side raw fallback hop and the artist
            portraits connect to these hosts directly — a preconnected socket
            removes the cold DNS+TCP+TLS stall from those late loads. */}
        <link rel="preconnect" href="https://c.saavncdn.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://is1-ssl.mzstatic.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://lh3.googleusercontent.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://i.scdn.co" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://archive.org" />
      </head>
      <body
        suppressHydrationWarning
        className={`${inter.variable} ${interTight.variable} ${geistMono.variable} font-sans antialiased bg-background text-foreground`}
      >
        {/* D-30: the shell mounts ONCE here — navigation swaps the view slot
            without ever tearing down chrome, player, or audio. */}
        <AppShell>{children}</AppShell>
        {/* D162 — mobile toast seat: the mini capsule occupies ~76–140px above
            the bottom edge on phones; 110px landed toasts ON the pill. 152px
            clears it while staying in reach on desktop (desktop has no capsule
            overlap at this offset either). D186 — sonner's ≤600px media query
            reads --mobile-offset-*, NOT --offset-*, and mobileOffset defaulted
            to 16px: on every phone the seat collapsed onto the dock and the
            tab bar, and the toast wall literally ATE taps on the Queue button
            and the capsule (measured: toast bottom edge at 16px over a 152px
            intent; elementsFromPoint → toast <div> instead of the button).
            mobileOffset now carries the same 152px seat on phones. */}
        <Toaster position="bottom-right" offset={{ bottom: 152 }} mobileOffset={{ bottom: 152 }} />
      </body>
    </html>
  );
}
