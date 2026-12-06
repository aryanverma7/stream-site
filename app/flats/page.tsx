"use client";

import dynamic from "next/dynamic";
import { PageLoader } from "@/components/PageLoader";

/** The flat finder (admin only, gated by the backend). Browser-only, like /admin. */
const FlatsPage = dynamic(() => import("@/components/flats/FlatsPage").then((m) => m.FlatsPage), {
  ssr: false,
  loading: () => <PageLoader label="Loading the flat finder" />,
});

export default function Flats() {
  return <FlatsPage />;
}
