import type { Database } from "@/integrations/supabase/types";

export type AssetStatus = Database["public"]["Enums"]["asset_status"];

export const ASSET_STATUS_LABEL: Record<AssetStatus, string> = {
  available: "Dostupno",
  reserved: "Rezervisano",
  at_event: "Na događaju",
  in_transit: "U transportu",
  returned: "Vraćeno",
  damaged: "Oštećeno",
  in_service: "Na servisu",
  written_off: "Rashodovano",
};

const JUSTIFIED_OUT_STATUSES = new Set(["at_event", "in_transit", "reserved"]);

export function getAuditLineResolution(params: {
  expectedQty: number;
  countedQty: number;
  assetStatus?: string | null;
  note?: string | null;
  auditCompleted?: boolean;
}): {
  kind: "matched" | "surplus" | "on_revers" | "in_service" | "write_off_proposal" | "missing";
  label: string;
} {
  const { expectedQty, countedQty, assetStatus, note, auditCompleted } = params;
  const diff = Math.round((countedQty - expectedQty) * 1000) / 1000;

  if (diff > 0) return { kind: "surplus", label: "Višak" };
  if (diff === 0) return { kind: "matched", label: "U redu" };

  if (assetStatus && JUSTIFIED_OUT_STATUSES.has(assetStatus)) {
    return { kind: "on_revers", label: "Na reversu / terenu" };
  }
  if (assetStatus === "in_service") {
    return { kind: "in_service", label: "Na servisu" };
  }

  const noteLower = (note || "").toLowerCase();
  if (noteLower.includes("otpis") || noteLower.includes("rashod") || auditCompleted) {
    return { kind: "write_off_proposal", label: "Predlog za otpis / rashod" };
  }
  return { kind: "missing", label: "Nedostaje" };
}
