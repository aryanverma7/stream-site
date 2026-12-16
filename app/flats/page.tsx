"use client";

import dynamic from "next/dynamic";
import { PageLoader } from "@/components/PageLoader";
import "@/components/flats/flats.css";

/** The flat finder (admin only, gated by the backend). Browser-only, like /admin. */
const FlatsPage = dynamic(() => import("@/components/flats/FlatsPage").then((m) => m.FlatsPage), {
  ssr: false,
  // Inside .p3r so the loader wears the flats page's moonlight look, not the Persona 5 one.
  loading: () => (
    <div className="p3r">
      <PageLoader label="Loading the flat finder" />
    </div>
  ),
});

export default function Flats() {
  return <FlatsPage />;
}
