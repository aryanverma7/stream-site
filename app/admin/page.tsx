"use client";

import dynamic from "next/dynamic";
import { PageLoader } from "@/components/PageLoader";

/**
 * The admin dashboard. Gated by the backend's auth middleware, not here.
 * Browser-only, so the exported page is the loader until the dashboard's script arrives.
 */
const AdminDashboard = dynamic(() => import("@/components/admin/AdminDashboard").then((m) => m.AdminDashboard), {
  ssr: false,
  loading: () => <PageLoader label="Loading the dashboard" />,
});

export default function AdminPage() {
  return <AdminDashboard />;
}
