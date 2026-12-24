import type { Metadata } from "next";

import { WebhooksScreen } from "@/features/integrations";
import { RequirePermission } from "@/features/permissions";

export const metadata: Metadata = { title: "Webhook integrasi · Pengaturan · Buloo" };

/** Gated on `apiClients:read`; changing a webhook needs `apiClients:manage` (checked in the screen). */
export default function IntegrationWebhooksPage() {
  return (
    <RequirePermission feature="apiClients" action="read">
      <WebhooksScreen />
    </RequirePermission>
  );
}
