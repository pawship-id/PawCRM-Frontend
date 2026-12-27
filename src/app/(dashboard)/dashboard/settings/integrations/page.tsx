import type { Metadata } from "next";

import { ApiClientsScreen } from "@/features/integrations";
import { RequirePermission } from "@/features/permissions";

export const metadata: Metadata = { title: "Integrasi · Pengaturan · Buloo" };

/** Gated on `apiClients:read`, the grant GET /api/api-clients enforces. */
export default function IntegrationsPage() {
  return (
    <RequirePermission feature="apiClients" action="read">
      <ApiClientsScreen />
    </RequirePermission>
  );
}
