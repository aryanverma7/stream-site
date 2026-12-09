"use client";

import dynamic from "next/dynamic";
import { PageLoader } from "@/components/PageLoader";

/** The interview-prep roadmap. Admin only: core/auth.py redirects a session-less /prep visit to login, /api/prep answers 401 without a session and 403 to non-admins (stream-backend prep-api, prep-page-gate). */
const PrepPage = dynamic(() => import("@/components/prep/PrepPage").then((m) => m.PrepPage), {
  ssr: false,
  loading: () => <PageLoader label="Loading your plan" />,
});

export default function Page() {
  return <PrepPage />;
}
