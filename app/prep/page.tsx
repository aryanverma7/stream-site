"use client";

import dynamic from "next/dynamic";
import { PageLoader } from "@/components/PageLoader";

/** The interview-prep roadmap. Admin only: the backend's auth middleware gates /prep like /admin. */
const PrepPage = dynamic(() => import("@/components/prep/PrepPage").then((m) => m.PrepPage), {
  ssr: false,
  loading: () => <PageLoader label="Loading your plan" />,
});

export default function Page() {
  return <PrepPage />;
}
