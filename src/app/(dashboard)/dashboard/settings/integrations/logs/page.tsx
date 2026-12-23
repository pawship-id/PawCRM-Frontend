import type { Metadata } from "next";

import { ApiLogsScreen } from "@/features/integrations";
import { RequirePermission } from "@/features/permissions";

export const metadata: Metadata = { title: "Log integrasi · Pengaturan · Buloo" };

/** Gated on `apiClients:read`, the grant GET /api/api-clients/logs enforces. */
export default function IntegrationLogsPage() {
  return (
    <RequirePermission feature="apiClients" action="read">
      <ApiLogsScreen />
    </RequirePermission>
  );
}
