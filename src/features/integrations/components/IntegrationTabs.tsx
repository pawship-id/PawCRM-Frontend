"use client";

import { PageTabs } from "@/components";
import { SETTINGS_PATHS } from "@/features/settings/paths";

export function IntegrationTabs() {
  return (
    <PageTabs
      ariaLabel="Bagian integrasi"
      tabs={[
        { label: "API key", href: SETTINGS_PATHS.integrasi, exact: true },
        { label: "Webhook", href: SETTINGS_PATHS.integrasiWebhook },
        { label: "Log permintaan", href: SETTINGS_PATHS.integrasiLog },
      ]}
    />
  );
}
