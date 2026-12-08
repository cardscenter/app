import type { StatusTone } from "@/components/dashboard/ui/status-badge";

export const CLAIM_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  NEW: { label: "Nieuw", tone: "warning" },
  INVESTIGATING: { label: "Onderzoek loopt", tone: "info" },
  WAITING_CUSTOMER: { label: "Wacht op klant", tone: "neutral" },
  RESOLVED: { label: "Opgelost", tone: "success" },
  REJECTED: { label: "Afgewezen", tone: "neutral" },
};
