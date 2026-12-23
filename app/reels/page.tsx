import type { Metadata, Viewport } from "next";
import { ReelsPage } from "@/components/reels/ReelsPage";

export const metadata: Metadata = {
  title: "Rate the reels",
  description: "Watch DualBladeX's next reels, score them and say why.",
  robots: { index: false, follow: false },
};

/** `cover` so env(safe-area-inset-*) has values on phones with a notch. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0e1116" };

/** This page's own faces, so the other pages do not ask for them. Devanagari downloads only when a text uses it. */
const FONTS = "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400..700&family=Noto+Sans+Devanagari:wght@400..700&family=Space+Grotesk:wght@400..700&display=swap";

/** Open without a session: signed-out visitors see what it is and how to sign in. */
export default function Reels() {
  return (
    <>
      <link rel="stylesheet" href={FONTS} precedence="default" />
      <ReelsPage />
    </>
  );
}
