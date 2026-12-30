import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CLOCK OUT (打卡下班)",
  description:
    "A satirical pixel-art browser RPG about surviving the modern office until you can clock out.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
