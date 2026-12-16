import type { ExportStatus } from "@/lib/api/types";
export const STATUS_TONE: Record<ExportStatus, "amber" | "green" | "red" | "gray"> = {
  PENDING_MANAGER: "amber",
  PENDING_ADMIN: "amber",
  APPROVED: "green",
  REJECTED: "red",
  EXPIRED: "gray",
};
