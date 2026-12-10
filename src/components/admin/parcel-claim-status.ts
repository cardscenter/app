import type { StatusTone } from "@/components/dashboard/ui/status-badge";

export const CLAIM_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  NEW: { label: "Nieuw", tone: "warning" },
  INVESTIGATING: { label: "Onderzoek loopt", tone: "info" },
  WAITING_CUSTOMER: { label: "Wacht op klant", tone: "neutral" },
  RESOLVED: { label: "Opgelost", tone: "success" },
  REJECTED: { label: "Afgewezen", tone: "neutral" },
};

export const INSURANCE_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  FILED: { label: "Claim ingediend", tone: "info" },
  APPROVED: { label: "Goedgekeurd", tone: "success" },
  PAID: { label: "Uitbetaald", tone: "success" },
  REJECTED: { label: "Afgewezen door XCover", tone: "warning" },
  WITHDRAWN: { label: "Ingetrokken", tone: "neutral" },
};
