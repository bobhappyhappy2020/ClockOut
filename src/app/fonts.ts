import { Inter, Noto_Sans_SC, Silkscreen } from "next/font/google";

const silkscreen = Silkscreen({
  weight: ["400", "700"],
  subsets: ["latin"],
  variable: "--font-silkscreen",
});

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

// Split into many small files by character range. Without preload, the browser
// only downloads the ranges it needs, so English players fetch almost none.
const notoSansSc = Noto_Sans_SC({ preload: false, variable: "--font-noto-sc" });

export const fontVariables = [silkscreen, inter, notoSansSc]
  .map((font) => font.variable)
  .join(" ");
