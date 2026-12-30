import type { Metadata, Viewport } from "next";
import { fontVariables } from "@/app/fonts";
import { LanguageProvider } from "@/components/language-provider";
import { SettingsModal } from "@/components/settings-modal";
import "./globals.css";

// The page title is rendered by LanguageProvider so it can follow the language.
export const metadata: Metadata = {
  description:
    "A satirical pixel-art browser RPG about surviving the modern office until you can clock out.",
};

export const viewport: Viewport = {
  themeColor: "#073b4c",
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={fontVariables}>
      <body>
        <LanguageProvider>
          {children}
          <SettingsModal />
        </LanguageProvider>
      </body>
    </html>
  );
}
