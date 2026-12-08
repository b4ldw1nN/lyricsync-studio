import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LyricSync Studio — YouTube Music, LRCLIB & Unison",
  description:
    "Write, edit, tap-to-sync, and publish synced lyrics to LRCLIB and Unison using YouTube Music playback.",
};

export const viewport: Viewport = {
  themeColor: "#08090d",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="dark h-full antialiased" suppressHydrationWarning>
      <body
        className="min-h-full bg-[#08090d] font-sans text-zinc-100"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
