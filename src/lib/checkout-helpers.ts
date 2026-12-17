import { supabase } from "@/integrations/supabase/client";
import { getStoredCompanySettings } from "@/features/company/use-company-settings";
import { formatDateTime } from "@/lib/format";
import type { ThermalReceiptData } from "@/lib/thermal";

export type AssetAvailabilityRow = {
  id: string;
  code: string;
  name: string;
  serial_number: string | null;
  status: string;
  quantity: number;
  unit: string | null;
  available_quantity: number;
  reserved_event_names?: string[];
};

/**
 * Generates a unique human-friendly revers code (e.g. REV-A7K2M9).
 */
export function generateReversCode(prefix = "REV"): string {
  const cleanPrefix = (prefix || "REV").trim().toUpperCase().replace(/-+$/, "");
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${cleanPrefix}-${code}`;
}

/**
 * Computes currently available quantities for assets by subtracting open checkout quantities.
 */
export async function getOpenCheckoutQtyMap(assetIds?: string[]): Promise<Map<string, number>> {
  let query = supabase
    .from("checkouts")
    .select("asset_id, quantity")
    .is("returned_at", null);

  if (assetIds && assetIds.length > 0 && assetIds.length <= 80) {
    query = query.in("asset_id", assetIds);
  }

  const { data } = await query;
  const map = new Map<string, number>();
  for (const row of data ?? []) {
    const prev = map.get(row.asset_id) ?? 0;
    map.set(row.asset_id, prev + (row.quantity ?? 1));
  }
  return map;
}

/**
 * Updates asset status after a checkout based on remaining available stock.
 * Multi-unit assets remain 'available' while at least 1 unit stays in stock.
 */
export async function syncAssetStatusAfterCheckout(
  assetId: string,
  totalAssetQty: number,
  eventId: string | null
) {
  const openMap = await getOpenCheckoutQtyMap([assetId]);
  const checkedOutTotal = openMap.get(assetId) ?? 0;
  const remaining = Math.max(0, (totalAssetQty || 1) - checkedOutTotal);

  if (remaining > 0) {
    await supabase.from("assets").update({ status: "available" }).eq("id", assetId);
  } else {
    await supabase
      .from("assets")
      .update({ status: eventId ? "at_event" : "in_transit" })
      .eq("id", assetId);
  }
}

/**
 * Updates asset status after a return based on remaining open checkouts and damage/missing flags.
 */
export async function syncAssetStatusAfterReturn(
  assetId: string,
  opts?: { damaged?: boolean; missing?: boolean }
) {
  const [{ data: asset }, openMap] = await Promise.all([
    supabase.from("assets").select("quantity").eq("id", assetId).maybeSingle(),
    getOpenCheckoutQtyMap([assetId]),
  ]);

  const totalQty = asset?.quantity ?? 1;
  const remainingOut = openMap.get(assetId) ?? 0;
  const remainingInStock = Math.max(0, totalQty - remainingOut);

  let nextStatus: "available" | "at_event" | "in_transit" | "damaged" | "written_off" = "available";
  if (opts?.damaged && remainingOut === 0) {
    nextStatus = "damaged";
  } else if (opts?.missing && remainingInStock === 0 && remainingOut === 0) {
    nextStatus = "written_off";
  } else if (remainingInStock > 0) {
    nextStatus = "available";
  } else if (remainingOut > 0) {
    nextStatus = "in_transit";
  }

  await supabase.from("assets").update({ status: nextStatus }).eq("id", assetId);
}

/**
 * Builds ThermalReceiptData using configured company settings.
 */
export function buildThermalReceiptData(params: {
  reversCode: string;
  eventName?: string | null;
  clientName?: string | null;
  checkedOutTo: string;
  checkedOutAt: string;
  expectedReturnAt?: string | null;
  conditionOut?: string | null;
  notes?: string | null;
  signatureDataUrl?: string | null;
  items: {
    code: string;
    name: string;
    serialNumber?: string | null;
    quantity?: number | null;
    unit?: string | null;
  }[];
}): ThermalReceiptData {
  const company = getStoredCompanySettings();
  return {
    reversCode: params.reversCode,
    eventName: params.eventName ?? null,
    clientName: params.clientName ?? null,
    checkedOutTo: params.checkedOutTo,
    checkedOutAt: formatDateTime(params.checkedOutAt),
    expectedReturnAt: params.expectedReturnAt ? formatDateTime(params.expectedReturnAt) : null,
    conditionOut: params.conditionOut ?? null,
    notes: params.notes ?? null,
    signatureDataUrl: params.signatureDataUrl ?? null,
    items: params.items,
    company: {
      name: company.name || company.short_name || "Inventar",
      pib: company.pib || undefined,
      mb: company.mb || undefined,
      phone: company.phone || undefined,
      address: company.address || undefined,
      city: company.city || undefined,
      disclaimer: company.revers_disclaimer || undefined,
    },
  };
}
