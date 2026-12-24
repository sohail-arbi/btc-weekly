import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import "./shell.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  title: "Wolf Terminal — BTC Daily & Weekly Predictor",
  description: "See how similar past days and weeks finished, and find coins where EMA 200 meets VWAP.",
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    shortcut: '/icon.svg',
    apple: '/icon.svg',
  },
  openGraph: {
    title: "Wolf Terminal — BTC Daily & Weekly Predictor",
    description: "See how similar past days and weeks finished, and find coins where EMA 200 meets VWAP.",
    type: "website",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-theme="dark" className="theme-dark" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        {children}
      </body>
    </html>
  );
}
