import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState, useMemo, useRef, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageContainer } from "@/components/layout/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CheckCircle2,
  Camera,
  X,
  Search,
  FileDown,
  Printer,
  Plus,
  Minus,
  ArrowLeft,
  Barcode,
  Layers,
  MessageSquare,
  PackageSearch,
  Calendar,
  Clock,
  Check,
  Ban,
  Pause,
  Play,
  RotateCcw,
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ListChecks,
  ScanLine,
  Maximize2,
} from "lucide-react";
import { CameraScanner } from "@/components/scanner/CameraScanner";
import { InventoryPrintReport, type InventoryReportLine } from "@/components/inventory/InventoryPrintReport";
import { formatWorkUnitLabel } from "@/components/assets/WorkUnitDialog";
import { useAuth } from "@/features/auth/use-auth";
import { toast } from "sonner";
import { exportCsv } from "@/lib/csv";
import { playScanSuccess, playScanError } from "@/lib/sound";
import { formatDateTime, formatQty } from "@/lib/format";
import { getAuditLineResolution } from "@/lib/status";

function QuantityNumberInput({
  value,
  disabled,
  onCommit,
}: {
  value: number;
  disabled?: boolean;
  onCommit: (nextQty: number) => void;
}) {
  const [draft, setDraft] = useState(formatQty(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatQty(value));
    }
  }, [value, focused]);

  const commit = () => {
    const normalized = draft.trim().replace(",", ".");
    const parsed = Number(normalized);
    if (!normalized || Number.isNaN(parsed) || parsed < 0) {
      setDraft(formatQty(value));
      return;
    }
    const rounded = Math.round(parsed * 1000) / 1000;
    if (rounded !== value) {
      onCommit(rounded);
    } else {
      setDraft(formatQty(value));
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      disabled={disabled}
      value={draft}
      aria-label="Popisana količina"
      onFocus={(e) => {
        setFocused(true);
        e.target.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          (e.currentTarget as HTMLInputElement).blur();
        } else if (e.key === "Escape") {
          setDraft(formatQty(value));
          setFocused(false);
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className="font-mono text-sm font-bold w-14 h-7 text-center text-foreground bg-transparent focus:bg-muted/60 rounded outline-none focus:ring-1 focus:ring-primary"
    />
  );
}

function AuditLineRow({
  line,
  isEditable,
  isUpdating,
  onUpdateQty,
  onEditNote,
}: {
  line: InventoryReportLine;
  isEditable: boolean;
  isUpdating: boolean;
  onUpdateQty: (lineId: string, nextQty: number) => void;
  onEditNote: (payload: { id: string; name: string; note: string }) => void;
}) {
  const asset = line.assets;
  const expected = Number(line.expected_qty || 0);
  const counted = Number(line.counted_qty || 0);
  const diff = Math.round((counted - expected) * 1000) / 1000;
  const isExactMatch = counted === expected && (expected > 0 || counted > 0);
  const isOver = counted > expected;
  const isMissing = counted < expected;
  const unitLabel = asset?.unit || "kom";

  return (
    <div
      className={`grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 px-4 sm:px-5 py-3.5 items-center hover:bg-muted/30 transition-colors ${
        isMissing && counted === 0
          ? "bg-rose-500/2"
          : isOver
          ? "bg-amber-500/2"
          : ""
      }`}
    >
      {/* Code & S/N */}
      <div className="lg:col-span-2 flex items-center justify-between lg:block gap-2">
        <div className="space-y-0.5">
          <span className="font-mono text-xs font-bold text-primary tracking-wider block">
            {asset?.code || "BEZ ŠIFRE"}
          </span>
          {asset?.serial_number && (
            <span className="text-[10px] text-muted-foreground font-mono block">
              S/N: {asset.serial_number}
            </span>
          )}
        </div>
        <div className="lg:hidden">
          {isExactMatch ? (
            <Badge variant="outline" className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30 gap-1 text-[11px]">
              <Check className="h-3 w-3" /> U redu
            </Badge>
          ) : isOver ? (
            <Badge variant="outline" className="bg-amber-500/15 text-amber-500 border-amber-500/30 gap-1 text-[11px]">
              Višak (+{formatQty(diff)})
            </Badge>
          ) : (
            <Badge variant="outline" className="bg-rose-500/15 text-rose-500 border-rose-500/30 gap-1 text-[11px]">
              Fali ({formatQty(diff)})
            </Badge>
          )}
        </div>
      </div>

      {/* Name, Work Unit, Status, Category, Location, Note */}
      <div className="lg:col-span-4 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-sm text-foreground leading-tight">
            {asset?.name || "Nepoznat artikal"}
          </span>
          {asset?.status === "at_event" && (
            <Badge variant="outline" className="text-[10px] py-0 px-1.5 bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30">
              Na terenu (revers)
            </Badge>
          )}
          {asset?.status === "in_service" && (
            <Badge variant="outline" className="text-[10px] py-0 px-1.5 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30">
              Na servisu
            </Badge>
          )}
          {asset?.status === "damaged" && (
            <Badge variant="outline" className="text-[10px] py-0 px-1.5 bg-rose-500/15 text-rose-500 border-rose-500/30">
              Oštećeno
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {asset?.work_units && (
            <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
              <Building2 className="h-3 w-3" />
              {formatWorkUnitLabel(asset.work_units)}
            </span>
          )}
        </div>

        {line.note && (
          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-muted text-[11px] text-muted-foreground italic">
            <MessageSquare className="h-3 w-3 text-primary shrink-0" />
            <span>{line.note}</span>
          </div>
        )}
      </div>

      {/* Expected Qty */}
      <div className="lg:col-span-2 text-xs flex items-center justify-between lg:block">
        <span className="lg:hidden text-muted-foreground">Očekivano:</span>
        <span className="font-mono font-semibold text-foreground">
          {formatQty(expected)} {unitLabel}
        </span>
      </div>

      {/* Counted Quantity Controller (Direct numeric input + +/-) */}
      <div className="lg:col-span-2 flex items-center justify-between lg:justify-center gap-2">
        <span className="lg:hidden text-xs text-muted-foreground">Popisano:</span>
        {isEditable ? (
          <div className="flex items-center gap-1 bg-background border border-border/80 rounded-lg p-0.5">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 sm:h-7 sm:w-7 rounded"
              onClick={() =>
                onUpdateQty(line.id, Math.max(0, Math.round((counted - 1) * 1000) / 1000))
              }
              disabled={counted <= 0}
            >
              <Minus className="h-3.5 w-3.5" />
            </Button>
            <QuantityNumberInput
              value={counted}
              disabled={isUpdating}
              onCommit={(nextQty) => onUpdateQty(line.id, nextQty)}
            />
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 sm:h-7 sm:w-7 rounded"
              onClick={() =>
                onUpdateQty(line.id, Math.round((counted + 1) * 1000) / 1000)
              }
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <span className="font-mono text-sm font-bold text-foreground">
            {formatQty(counted)} {unitLabel}
          </span>
        )}
      </div>

      {/* Status & Actions */}
      <div className="lg:col-span-2 flex items-center justify-between lg:justify-end gap-2">
        <div className="hidden lg:block">
          {isExactMatch ? (
            <Badge variant="outline" className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30 gap-1 text-[11px]">
              <Check className="h-3 w-3" /> U redu
            </Badge>
          ) : isOver ? (
            <Badge variant="outline" className="bg-amber-500/15 text-amber-500 border-amber-500/30 gap-1 text-[11px]">
              Višak (+{formatQty(diff)})
            </Badge>
          ) : (
            <Badge variant="outline" className="bg-rose-500/15 text-rose-500 border-rose-500/30 gap-1 text-[11px]">
              Fali ({formatQty(diff)})
            </Badge>
          )}
        </div>

        {isEditable && (
          <div className="flex items-center gap-1 ml-auto lg:ml-0">
            {counted !== expected && (
              <Button
                variant="ghost"
                size="sm"
                title="Potvrdi očekivano stanje"
                className="h-8 sm:h-7 px-2.5 sm:px-2 text-xs text-primary hover:bg-primary/10"
                onClick={() => onUpdateQty(line.id, expected)}
              >
                Sravni
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 sm:h-7 sm:w-7 text-muted-foreground hover:text-foreground"
              title="Dodaj/izmeni napomenu"
              onClick={() =>
                onEditNote({ id: line.id, name: asset?.name || "", note: line.note || "" })
              }
            >
              <MessageSquare className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function InventoryDetails() {
  const { inventoryId } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canManage = hasPermission("inventory");

  // Scanning & Continuous Audit Session State
  const [scanning, setScanning] = useState(false);
  const [scannerFullscreen, setScannerFullscreen] = useState(false);
  const [hudExpanded, setHudExpanded] = useState(false);
  const [continuousMode, setContinuousMode] = useState(true);
  const [scanPaused, setScanPaused] = useState(false);
  const [batchLimit, setBatchLimit] = useState<number>(50); // Optimal default: 50 scans per batch (0 = unlimited)
  const [sessionTotalScans, setSessionTotalScans] = useState(0);
  const [sessionItems, setSessionItems] = useState<
    Array<{
      assetId: string;
      lineId: string;
      code: string;
      name: string;
      unit: string;
      sessionCount: number;
      totalCounted: number;
      expectedQty: number;
      lastScannedAt: string;
    }>
  >([]);
  const [lastScannedLabel, setLastScannedLabel] = useState<string | null>(null);
  const [scanErrorMsg, setScanErrorMsg] = useState<string | null>(null);
  const [lastCode, setLastCode] = useState<string | null>(null);
  const [barcodeInput, setBarcodeInput] = useState("");
  const barcodeInputRef = useRef<HTMLInputElement>(null);

  // Filters & Search
  const [search, setSearch] = useState("");
  const [manualSearchQuery, setManualSearchQuery] = useState("");
  const [markManualWithoutQr, setMarkManualWithoutQr] = useState(true);
  const [manualQtyDrafts, setManualQtyDrafts] = useState<Record<string, string>>({});
  const [filterTab, setFilterTab] = useState<"all" | "uncounted" | "missing" | "found" | "surplus">("all");
  const [workUnitFilter, setWorkUnitFilter] = useState<string>("all");
  const [groupByWorkUnit, setGroupByWorkUnit] = useState<boolean>(true);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [visibleLimit, setVisibleLimit] = useState<number>(60);

  // Mobile Field Ergonomics State
  const [mobilePane, setMobilePane] = useState<"scan" | "list">("scan");
  const [showMobileStats, setShowMobileStats] = useState<boolean>(false);

  // Modals
  const [reportOpen, setReportOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [proposeWriteOff, setProposeWriteOff] = useState(true);
  const [reconcileSurpluses, setReconcileSurpluses] = useState(false);
  const [addAssetOpen, setAddAssetOpen] = useState(false);
  const [assetSearchQuery, setAssetSearchQuery] = useState("");

  // Per-line note editing modal
  const [editingNoteLine, setEditingNoteLine] = useState<{ id: string; name: string; note: string } | null>(null);

  // Fetch inventory details
  const { data: inv, isLoading: invLoading } = useQuery({
    queryKey: ["inventory", inventoryId!],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventories")
        .select("*, work_units:work_unit_id(id, code, name)")
        .eq("id", inventoryId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  // Fetch inventory lines with assets
  const { data: lines, isLoading: linesLoading } = useQuery({
    queryKey: ["inventory-lines", inventoryId!],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory_lines")
        .select("*, assets:asset_id(id, code, name, serial_number, barcode, qr_code, unit, status, quantity, purchase_value, written_off_value, current_value, work_unit_id, work_units:work_unit_id(id, code, name))")
        .eq("inventory_id", inventoryId!);
      if (error) throw error;
      return (data as unknown as InventoryReportLine[]) ?? [];
    },
  });

  // Shared global search query for manual entry (both inline non-QR search & unlisted asset modal)
  const activeAssetQuery = useMemo(() => {
    const inlineQ = manualSearchQuery.trim();
    if (inlineQ.length >= 2) return inlineQ;
    if (addAssetOpen && assetSearchQuery.trim().length >= 2) return assetSearchQuery.trim();
    return "";
  }, [manualSearchQuery, addAssetOpen, assetSearchQuery]);

  const { data: searchableAssets, isLoading: searchingAssets } = useQuery({
    queryKey: ["search-assets-for-audit", activeAssetQuery],
    enabled: activeAssetQuery.length >= 2,
    queryFn: async () => {
      const q = activeAssetQuery;
      const { data, error } = await supabase
        .from("assets")
        .select("id, code, name, serial_number, unit, work_unit_id, work_units:work_unit_id(id, code, name)")
        .or(`code.ilike.%${q}%,name.ilike.%${q}%,barcode.ilike.%${q}%,serial_number.ilike.%${q}%`)
        .limit(12);
      if (error) throw error;
      return data ?? [];
    },
  });

  const pushSessionEntry = useCallback(
    (
      res: {
        assetId: string;
        lineId: string;
        code: string;
        name: string;
        unit: string;
        totalCounted: number;
        expectedQty: number;
      },
      sourceLabel?: string
    ) => {
      const nextSessionTotal = sessionTotalScans + 1;
      setSessionTotalScans(nextSessionTotal);

      setSessionItems((prev) => {
        const existingIdx = prev.findIndex((item) => item.assetId === res.assetId);
        const nowStr = new Date().toLocaleTimeString("sr-RS", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });
        if (existingIdx !== -1) {
          const updated = {
            ...prev[existingIdx],
            lineId: res.lineId,
            unit: res.unit,
            sessionCount: prev[existingIdx].sessionCount + 1,
            totalCounted: res.totalCounted,
            expectedQty: res.expectedQty,
            lastScannedAt: nowStr,
          };
          return [updated, ...prev.filter((_, i) => i !== existingIdx)].slice(0, 100);
        }
        return [
          {
            assetId: res.assetId,
            lineId: res.lineId,
            code: res.code,
            name: res.name,
            unit: res.unit,
            sessionCount: 1,
            totalCounted: res.totalCounted,
            expectedQty: res.expectedQty,
            lastScannedAt: nowStr,
          },
          ...prev,
        ].slice(0, 100);
      });

      const qtyProgress =
        res.expectedQty > 0
          ? `${formatQty(res.totalCounted)} / ${formatQty(res.expectedQty)} ${res.unit}`
          : `${formatQty(res.totalCounted)} ${res.unit}`;
      const counterTag = batchLimit > 0 ? `[${nextSessionTotal}/${batchLimit}] ` : `[${nextSessionTotal}] `;
      const prefix = sourceLabel ? `${sourceLabel} ` : "";
      setLastScannedLabel(`${counterTag}${prefix}${res.name} · Popisano: ${qtyProgress}`);
      return { nextSessionTotal, qtyProgress };
    },
    [batchLimit, sessionTotalScans]
  );

  // Mutation: Scan code (either by camera or laser wedge scanner)
  const scanMut = useMutation({
    mutationFn: async (code: string) => {
      const trimmed = code.trim();
      if (!trimmed) return null;

      // 1) Find asset in database
      const { data: asset, error } = await supabase
        .from("assets")
        .select("id, code, name, quantity, unit")
        .or(`code.eq.${trimmed},qr_code.eq.${trimmed},barcode.eq.${trimmed},serial_number.eq.${trimmed}`)
        .limit(1)
        .maybeSingle();
      if (error) throw error;

      if (!asset) {
        playScanError();
        throw new Error(`Artikal sa šifrom/barkodom „${trimmed}“ nije pronađen u bazi!`);
      }

      const { data: { user } } = await supabase.auth.getUser();

      // Fetch live inventory_line directly from DB to prevent stale-closure races in rapid continuous scanning
      const { data: existingLine, error: existingErr } = await supabase
        .from("inventory_lines")
        .select("id, counted_qty, expected_qty")
        .eq("inventory_id", inventoryId!)
        .eq("asset_id", asset.id)
        .limit(1)
        .maybeSingle();
      if (existingErr) throw existingErr;

      let lineId: string;
      let totalCountedAfter: number;
      let expectedQtyAfter: number;

      if (existingLine) {
        const nextQty = Math.round(((existingLine.counted_qty ?? 0) + 1) * 1000) / 1000;
        const { error: e2 } = await supabase
          .from("inventory_lines")
          .update({
            counted_qty: nextQty,
            scanned_at: new Date().toISOString(),
            scanned_by: user?.id ?? null,
          })
          .eq("id", existingLine.id);
        if (e2) throw e2;
        lineId = existingLine.id;
        totalCountedAfter = nextQty;
        expectedQtyAfter = existingLine.expected_qty ?? 0;
      } else {
        // Discovered asset that was not originally pre-seeded in this audit
        const { data: insertedLine, error: e2 } = await supabase
          .from("inventory_lines")
          .insert({
            inventory_id: inventoryId!,
            asset_id: asset.id,
            expected_qty: 0,
            counted_qty: 1,
            scanned_at: new Date().toISOString(),
            scanned_by: user?.id ?? null,
            note: "Pronađeno vanredno tokom popisa",
          })
          .select("id")
          .single();
        if (e2) throw e2;
        lineId = insertedLine.id;
        totalCountedAfter = 1;
        expectedQtyAfter = 0;
      }

      playScanSuccess();
      return {
        assetId: asset.id,
        lineId,
        code: asset.code,
        name: asset.name,
        unit: asset.unit || "kom",
        totalCounted: totalCountedAfter,
        expectedQty: expectedQtyAfter,
      };
    },
    onSuccess: (res) => {
      if (!res) return;
      setScanErrorMsg(null);
      const { nextSessionTotal, qtyProgress } = pushSessionEntry(res);

      toast.success(`Popisano: ${res.name} (${qtyProgress})`);
      qc.invalidateQueries({ queryKey: ["inventory-lines", inventoryId!] });

      if (!continuousMode) {
        setScanPaused(true);
      } else if (batchLimit > 0 && nextSessionTotal >= batchLimit) {
        setScanPaused(true);
        toast.info(`Dostignut limit serije od ${batchLimit} skenova. Proverite spisak i nastavite sledeću seriju.`);
      }
    },
    onError: (e) => {
      const msg = (e as Error).message;
      setScanErrorMsg(msg);
      toast.error(msg);
    },
  });

  const handleStartNextBatch = () => {
    setSessionTotalScans(0);
    setScanPaused(false);
    setScanErrorMsg(null);
  };

  // Handle Camera Scan
  const handleCameraScan = useCallback(
    (r: { code: string }) => {
      if (scanPaused || (batchLimit > 0 && sessionTotalScans >= batchLimit)) return;
      if (r.code === lastCode) return;
      setLastCode(r.code);
      scanMut.mutate(r.code);
      setTimeout(() => setLastCode(null), 1500);
    },
    [lastCode, scanMut, scanPaused, batchLimit, sessionTotalScans]
  );

  // Handle Manual Barcode Submit (Laser Wedge Scanner)
  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!barcodeInput.trim()) return;
    scanMut.mutate(barcodeInput.trim());
    setBarcodeInput("");
  };

  // Mutation: Update Counted Quantity (from list row)
  const updateQtyMut = useMutation({
    mutationFn: async ({ lineId, newQty }: { lineId: string; newQty: number }) => {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase
        .from("inventory_lines")
        .update({
          counted_qty: Math.max(0, newQty),
          scanned_by: user?.id ?? null,
        })
        .eq("id", lineId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-lines", inventoryId!] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  // Mutation: Save Item Note
  const saveNoteMut = useMutation({
    mutationFn: async ({ lineId, note }: { lineId: string; note: string }) => {
      const { error } = await supabase
        .from("inventory_lines")
        .update({ note: note.trim() || null })
        .eq("id", lineId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Napomena sačuvana");
      setEditingNoteLine(null);
      qc.invalidateQueries({ queryKey: ["inventory-lines", inventoryId!] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  // Unified Mutation: Manual search & count for assets without QR code (works for both listed & unlisted items)
  const manualCountMut = useMutation({
    mutationFn: async ({
      asset,
      mode,
      qty,
    }: {
      asset: { id: string; code: string; name: string; unit?: string | null };
      mode: "increment" | "match" | "set";
      qty?: number;
    }) => {
      const { data: { user } } = await supabase.auth.getUser();

      const { data: existingLine, error: existingErr } = await supabase
        .from("inventory_lines")
        .select("id, counted_qty, expected_qty, note")
        .eq("inventory_id", inventoryId!)
        .eq("asset_id", asset.id)
        .limit(1)
        .maybeSingle();
      if (existingErr) throw existingErr;

      let lineId: string;
      let totalCountedAfter: number;
      let expectedQtyAfter: number;

      if (existingLine) {
        const expected = Number(existingLine.expected_qty ?? 0);
        const current = Number(existingLine.counted_qty ?? 0);
        const nextQty =
          mode === "match"
            ? expected
            : mode === "set"
            ? Math.max(0, Math.round((qty ?? 0) * 1000) / 1000)
            : Math.round((current + 1) * 1000) / 1000;

        const nextNote = existingLine.note
          ? existingLine.note
          : markManualWithoutQr
          ? "Ručno popisano (bez QR)"
          : null;

        const { error: updErr } = await supabase
          .from("inventory_lines")
          .update({
            counted_qty: nextQty,
            note: nextNote,
            scanned_by: user?.id ?? null,
          })
          .eq("id", existingLine.id);
        if (updErr) throw updErr;

        lineId = existingLine.id;
        totalCountedAfter = nextQty;
        expectedQtyAfter = expected;
      } else {
        const initQty = mode === "set" ? Math.max(0, Math.round((qty ?? 1) * 1000) / 1000) : 1;
        const { data: inserted, error: insErr } = await supabase
          .from("inventory_lines")
          .insert({
            inventory_id: inventoryId!,
            asset_id: asset.id,
            expected_qty: 0,
            counted_qty: initQty,
            scanned_at: null,
            scanned_by: user?.id ?? null,
            note: markManualWithoutQr ? "Vanredno dodato ručno (bez QR)" : "Vanredno dodat artikal",
          })
          .select("id")
          .single();
        if (insErr) throw insErr;

        lineId = inserted.id;
        totalCountedAfter = initQty;
        expectedQtyAfter = 0;
      }

      playScanSuccess();
      return {
        assetId: asset.id,
        lineId,
        code: asset.code,
        name: asset.name,
        unit: asset.unit || "kom",
        totalCounted: totalCountedAfter,
        expectedQty: expectedQtyAfter,
      };
    },
    onSuccess: (res) => {
      const { qtyProgress } = pushSessionEntry(res, "[Ručno]");
      setManualQtyDrafts((prev) => {
        const copy = { ...prev };
        delete copy[res.assetId];
        return copy;
      });
      toast.success(`Ručno popisano: ${res.name} (${qtyProgress})`);
      qc.invalidateQueries({ queryKey: ["inventory-lines", inventoryId!] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  // Mutation: Complete Audit & Propose Write-Offs (never zeroes out or deletes missing assets!)
  const completeMut = useMutation({
    mutationFn: async () => {
      // 1) Optionally annotate unexplained missing lines as Write-Off Proposals in the audit log
      if (proposeWriteOff && lines) {
        const missingCandidates = lines.filter((l) => {
          const e = Number(l.expected_qty ?? 0);
          const c = Number(l.counted_qty ?? 0);
          if (c >= e) return false;
          const st = l.assets?.status;
          if (st === "at_event" || st === "in_transit" || st === "reserved" || st === "in_service") {
            return false;
          }
          const noteLower = (l.note || "").toLowerCase();
          return !noteLower.includes("otpis") && !noteLower.includes("rashod");
        });

        for (const l of missingCandidates) {
          const e = Number(l.expected_qty ?? 0);
          const c = Number(l.counted_qty ?? 0);
          const missQty = Math.round((e - c) * 1000) / 1000;
          const unit = l.assets?.unit || "kom";
          const tag = `Predlog za otpis / rashodovanje (manjak: ${formatQty(missQty)} ${unit})`;
          const nextNote = l.note ? `${l.note} · ${tag}` : tag;
          const { error: noteErr } = await supabase
            .from("inventory_lines")
            .update({ note: nextNote })
            .eq("id", l.id);
          if (noteErr) throw noteErr;
        }
      }

      // 2) Optionally update catalog quantities ONLY for physical surpluses (never zero-out missing stock)
      if (reconcileSurpluses && lines) {
        const surplusLines = lines.filter(
          (l) => l.assets?.id && Number(l.counted_qty ?? 0) > Number(l.expected_qty ?? 0)
        );
        for (const l of surplusLines) {
          const { error: qtyErr } = await supabase
            .from("assets")
            .update({ quantity: Math.max(0, Number(l.counted_qty ?? 0)) })
            .eq("id", l.assets!.id);
          if (qtyErr) throw qtyErr;
        }
      }

      // 3) Mark inventory as completed
      const { error } = await supabase
        .from("inventories")
        .update({
          status: "completed",
          completed_at: new Date().toISOString(),
        })
        .eq("id", inventoryId!);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Popis je uspešno zaključen! Otvaram zapisnik...");
      setCompleteOpen(false);
      qc.invalidateQueries({ queryKey: ["inventory", inventoryId!] });
      qc.invalidateQueries({ queryKey: ["inventory-lines", inventoryId!] });
      qc.invalidateQueries({ queryKey: ["inventories"] });
      qc.invalidateQueries({ queryKey: ["assets"] });
      setReportOpen(true);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  // Mutation: Cancel Audit
  const cancelMut = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("inventories")
        .update({ status: "cancelled" })
        .eq("id", inventoryId!);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.info("Popis je otkazan.");
      setCancelDialogOpen(false);
      qc.invalidateQueries({ queryKey: ["inventory", inventoryId!] });
      qc.invalidateQueries({ queryKey: ["inventories"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  // Auto focus barcode input only on desktop (fine pointer) so mobile keyboard doesn't pop up unexpectedly
  useEffect(() => {
    const isDesktop =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: fine)").matches;
    if (isDesktop && !scanning && barcodeInputRef.current) {
      barcodeInputRef.current.focus();
    }
  }, [scanning]);

  // Distinct work units present in this audit's lines (for table filter when multi-RJ)
  const availableWorkUnits = useMemo(() => {
    if (!lines) return [];
    const map = new Map<string, { id: string; code: string; name: string }>();
    lines.forEach((l) => {
      const wu = l.assets?.work_units;
      if (wu && l.assets?.work_unit_id && !map.has(l.assets.work_unit_id)) {
        map.set(l.assets.work_unit_id, {
          id: l.assets.work_unit_id,
          code: wu.code,
          name: wu.name,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
  }, [lines]);

  // Statistics
  const {
    totalExpected,
    totalCounted,
    totalMissing,
    totalSurplus,
    progress,
    uncountedLinesCount,
    missingLinesCount,
    unexplainedMissingLinesCount,
    foundLinesCount,
    surplusLinesCount,
  } = useMemo(() => {
    if (!lines) {
      return {
        totalExpected: 0,
        totalCounted: 0,
        totalMissing: 0,
        totalSurplus: 0,
        progress: 0,
        uncountedLinesCount: 0,
        missingLinesCount: 0,
        unexplainedMissingLinesCount: 0,
        foundLinesCount: 0,
        surplusLinesCount: 0,
      };
    }
    let exp = 0;
    let cnt = 0;
    let missing = 0;
    let surplus = 0;
    let uncountedLines = 0;
    let missingLines = 0;
    let unexplainedMissingLines = 0;
    let foundLines = 0;
    let surplusLines = 0;

    lines.forEach((l) => {
      const e = Number(l.expected_qty || 0);
      const c = Number(l.counted_qty || 0);
      exp += e;
      cnt += c;
      if (c === 0 && e > 0) {
        uncountedLines += 1;
      }
      if (c < e) {
        missing += e - c;
        missingLines += 1;
        const st = l.assets?.status;
        if (st !== "at_event" && st !== "in_transit" && st !== "reserved" && st !== "in_service") {
          unexplainedMissingLines += 1;
        }
      } else if (c > e) {
        surplus += c - e;
        surplusLines += 1;
      } else if (e > 0 || c > 0) {
        foundLines += 1;
      }
    });

    const prog = lines.length === 0 ? 0 : exp > 0 ? Math.min(100, Math.round(((exp - missing) / exp) * 100)) : 100;
    return {
      totalExpected: Math.round(exp * 1000) / 1000,
      totalCounted: Math.round(cnt * 1000) / 1000,
      totalMissing: Math.round(missing * 1000) / 1000,
      totalSurplus: Math.round(surplus * 1000) / 1000,
      progress: prog,
      uncountedLinesCount: uncountedLines,
      missingLinesCount: missingLines,
      unexplainedMissingLinesCount: unexplainedMissingLines,
      foundLinesCount: foundLines,
      surplusLinesCount: surplusLines,
    };
  }, [lines]);

  // Filtered Lines
  const filteredLines = useMemo(() => {
    if (!lines) return [];
    return lines
      .filter((l) => {
        const expected = Number(l.expected_qty || 0);
        const counted = Number(l.counted_qty || 0);

        // Status Filter Tab
        if (filterTab === "uncounted" && !(counted === 0 && expected > 0)) return false;
        if (filterTab === "missing" && counted >= expected) return false;
        if (filterTab === "found" && !(counted === expected && (expected > 0 || counted > 0))) return false;
        if (filterTab === "surplus" && counted <= expected) return false;

        // Work Unit Filter
        if (workUnitFilter !== "all" && (l.assets?.work_unit_id || "") !== workUnitFilter) return false;

        // Text Search
        if (search.trim()) {
          const q = search.toLowerCase();
          const asset = l.assets;
          const matchCode = asset?.code?.toLowerCase().includes(q);
          const matchName = asset?.name?.toLowerCase().includes(q);
          const matchSerial = asset?.serial_number?.toLowerCase().includes(q);
          const matchWu =
            asset?.work_units?.name?.toLowerCase().includes(q) ||
            asset?.work_units?.code?.toLowerCase().includes(q);
          const matchNote = l.note?.toLowerCase().includes(q);
          if (!matchCode && !matchName && !matchSerial && !matchWu && !matchNote) return false;
        }

        return true;
      })
      .sort((a, b) => (a.assets?.code ?? "").localeCompare(b.assets?.code ?? ""));
  }, [lines, filterTab, workUnitFilter, search]);

  useEffect(() => {
    setVisibleLimit(60);
  }, [filterTab, workUnitFilter, search, groupByWorkUnit]);

  // Group filtered lines by Work Unit (Radna jedinica)
  const groupedWorkUnits = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        code: string;
        label: string;
        items: InventoryReportLine[];
        expectedSum: number;
        countedSum: number;
        matchedItems: number;
      }
    >();

    filteredLines.forEach((l) => {
      const wu = l.assets?.work_units;
      const key = l.assets?.work_unit_id ?? "__none";
      const code = wu?.code ?? "ZZZ";
      const label = wu ? formatWorkUnitLabel(wu) : "Bez radne jedinice";
      let g = groups.get(key);
      if (!g) {
        g = { key, code, label, items: [], expectedSum: 0, countedSum: 0, matchedItems: 0 };
        groups.set(key, g);
      }
      g.items.push(l);
      const e = Number(l.expected_qty || 0);
      const c = Number(l.counted_qty || 0);
      g.expectedSum += e;
      g.countedSum += c;
      if (c >= e && (e > 0 || c > 0)) {
        g.matchedItems += 1;
      }
    });

    return Array.from(groups.values()).sort((a, b) => a.code.localeCompare(b.code));
  }, [filteredLines]);

  const lineByAssetId = useMemo(() => {
    const map = new Map<string, InventoryReportLine>();
    lines?.forEach((l) => {
      if (l.assets?.id) map.set(l.assets.id, l);
    });
    return map;
  }, [lines]);

  const manualSearchMatches = useMemo(() => {
    const q = manualSearchQuery.trim().toLowerCase();
    if (q.length < 2) return [];

    type QuickSearchItem = {
      id: string;
      code: string;
      name: string;
      serial_number?: string | null;
      unit: string;
      workUnitLabel: string | null;
      inAudit: boolean;
      expected: number;
      counted: number;
    };

    const inAuditMatches: QuickSearchItem[] = [];
    (lines ?? []).forEach((l) => {
      const a = l.assets;
      if (!a) return;
      const hit =
        a.code?.toLowerCase().includes(q) ||
        a.name?.toLowerCase().includes(q) ||
        a.serial_number?.toLowerCase().includes(q) ||
        a.work_units?.code?.toLowerCase().includes(q) ||
        a.work_units?.name?.toLowerCase().includes(q);
      if (!hit) return;
      inAuditMatches.push({
        id: a.id,
        code: a.code,
        name: a.name,
        serial_number: a.serial_number,
        unit: a.unit || "kom",
        workUnitLabel: a.work_units ? formatWorkUnitLabel(a.work_units) : null,
        inAudit: true,
        expected: Number(l.expected_qty || 0),
        counted: Number(l.counted_qty || 0),
      });
    });

    // Prioritize items not yet fully counted, then by code
    inAuditMatches.sort((a, b) => {
      const aUncounted = a.counted < a.expected ? 0 : 1;
      const bUncounted = b.counted < b.expected ? 0 : 1;
      if (aUncounted !== bUncounted) return aUncounted - bUncounted;
      return a.code.localeCompare(b.code);
    });

    const limitedInAudit = inAuditMatches.slice(0, 10);
    const seenIds = new Set(limitedInAudit.map((x) => x.id));

    const unlistedMatches: QuickSearchItem[] = [];
    (searchableAssets ?? []).forEach((a) => {
      if (seenIds.has(a.id) || lineByAssetId.has(a.id)) return;
      const wu = (a as unknown as { work_units?: { code: string; name: string } | null }).work_units;
      unlistedMatches.push({
        id: a.id,
        code: a.code,
        name: a.name,
        serial_number: a.serial_number,
        unit: a.unit || "kom",
        workUnitLabel: wu ? formatWorkUnitLabel(wu) : null,
        inAudit: false,
        expected: 0,
        counted: 0,
      });
    });

    return [...limitedInAudit, ...unlistedMatches.slice(0, 5)];
  }, [manualSearchQuery, lines, searchableAssets, lineByAssetId]);

  const commitManualDraftQty = useCallback(
    (item: { id: string; code: string; name: string; unit: string }) => {
      const raw = (manualQtyDrafts[item.id] ?? "").trim().replace(",", ".");
      const parsed = Number(raw);
      if (!raw || Number.isNaN(parsed) || parsed < 0) {
        toast.error("Unesite ispravnu količinu.");
        return;
      }
      manualCountMut.mutate({ asset: item, mode: "set", qty: parsed });
    },
    [manualQtyDrafts, manualCountMut]
  );

  const renderQuickEntryResultRow = useCallback(
    (item: {
      id: string;
      code: string;
      name: string;
      serial_number?: string | null;
      unit: string;
      workUnitLabel: string | null;
      inAudit: boolean;
      expected: number;
      counted: number;
    }) => {
      const draftVal = manualQtyDrafts[item.id] ?? "";
      return (
        <div
          key={item.id}
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2.5 rounded-lg bg-background border border-border/60 hover:border-primary/40 transition-colors text-xs"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-foreground truncate">{item.name}</span>
              <Badge
                variant="outline"
                className={`text-[10px] py-0 px-1.5 ${
                  item.inAudit
                    ? "bg-primary/10 text-primary border-primary/25"
                    : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30"
                }`}
              >
                {item.inAudit ? "U popisu" : "Van spiska"}
              </Badge>
              {item.workUnitLabel && (
                <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                  {item.workUnitLabel}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground font-mono">
              <span className="font-semibold text-foreground/80">{item.code}</span>
              {item.serial_number && <span>S/N: {item.serial_number}</span>}
              {item.inAudit && (
                <span>
                  Popisano:{" "}
                  <strong
                    className={
                      item.counted >= item.expected && item.expected > 0
                        ? "text-emerald-500"
                        : item.counted > 0
                        ? "text-amber-500"
                        : "text-rose-500"
                    }
                  >
                    {formatQty(item.counted)}
                  </strong>{" "}
                  / {formatQty(item.expected)} {item.unit}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div className="flex items-center gap-1">
              <Input
                type="text"
                inputMode="decimal"
                placeholder="Kol."
                value={draftVal}
                onChange={(e) =>
                  setManualQtyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitManualDraftQty(item);
                  }
                }}
                className="w-16 h-8 text-xs font-mono text-center px-1.5"
              />
              {draftVal.trim() !== "" && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 px-2 text-xs"
                  disabled={manualCountMut.isPending}
                  onClick={() => commitManualDraftQty(item)}
                >
                  Upiši
                </Button>
              )}
            </div>

            {item.inAudit && item.counted !== item.expected && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 px-2.5 text-xs text-primary border-primary/30 hover:bg-primary/10"
                disabled={manualCountMut.isPending}
                onClick={() => manualCountMut.mutate({ asset: item, mode: "match" })}
              >
                <Check className="h-3.5 w-3.5 mr-1" />
                Sravni ({formatQty(item.expected)})
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              className="h-8 px-2.5 text-xs gap-1"
              disabled={manualCountMut.isPending}
              onClick={() => manualCountMut.mutate({ asset: item, mode: "increment" })}
            >
              <Plus className="h-3.5 w-3.5" />
              {item.inAudit ? "1" : "Dodaj (1)"}
            </Button>
          </div>
        </div>
      );
    },
    [manualQtyDrafts, manualCountMut, commitManualDraftQty]
  );

  const handleToggleGroup = useCallback((key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleUpdateQty = useCallback(
    (lineId: string, nextQty: number) => {
      updateQtyMut.mutate({ lineId, newQty: nextQty });
    },
    [updateQtyMut]
  );

  const handleSwitchMobilePane = useCallback(
    (pane: "scan" | "list") => {
      setMobilePane(pane);
      if (pane === "list" && scanning) {
        setScanPaused(true);
      }
    },
    [scanning]
  );

  const openCameraScanner = useCallback((preferFullscreen: boolean) => {
    setMobilePane("scan");
    setScanPaused(false);
    setScanErrorMsg(null);
    setScanning(true);
    setScannerFullscreen(preferFullscreen);
  }, []);

  const closeCameraScanner = useCallback(() => {
    setScanning(false);
    setScannerFullscreen(false);
    setHudExpanded(false);
  }, []);

  const handleSessionMatch = useCallback(
    (it: { assetId: string; lineId: string; expectedQty: number }) => {
      updateQtyMut.mutate({ lineId: it.lineId, newQty: it.expectedQty });
      setSessionItems((prev) =>
        prev.map((row) =>
          row.assetId === it.assetId ? { ...row, totalCounted: it.expectedQty } : row
        )
      );
    },
    [updateQtyMut]
  );

  const handleSessionStep = useCallback(
    (it: { assetId: string; lineId: string; totalCounted: number }, delta: 1 | -1) => {
      if (delta === -1 && it.totalCounted <= 0) return;
      const nextTotal = Math.max(0, Math.round((it.totalCounted + delta) * 1000) / 1000);
      updateQtyMut.mutate({ lineId: it.lineId, newQty: nextTotal });
      setSessionTotalScans((c) => Math.max(0, c + delta));
      setSessionItems((prev) =>
        prev
          .map((row) =>
            row.assetId === it.assetId
              ? {
                  ...row,
                  sessionCount: Math.max(0, row.sessionCount + delta),
                  totalCounted: nextTotal,
                }
              : row
          )
          .filter((row) => row.sessionCount > 0)
      );
    },
    [updateQtyMut]
  );

  const visibleFlatLines = useMemo(() => filteredLines.slice(0, visibleLimit), [filteredLines, visibleLimit]);
  const remainingFlatCount = Math.max(0, filteredLines.length - visibleFlatLines.length);

  if (invLoading || !inv) {
    return (
      <PageContainer>
        <div className="flex items-center justify-center min-h-[50vh]">
          <div className="text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto text-primary animate-pulse">
              <Clock className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-muted-foreground">Učitavanje podataka o popisu...</p>
          </div>
        </div>
      </PageContainer>
    );
  }

  const isOpen = inv.status === "open";
  const isCompleted = inv.status === "completed";
  const isEditable = isOpen && canManage;
  const invWorkUnit = (inv as unknown as { work_units?: { code: string; name: string } | null }).work_units ?? null;
  const showGroupedByWu = groupByWorkUnit && availableWorkUnits.length > 0;

  return (
    <PageContainer>
      {/* Sticky Mini-Header Bar (Always reachable while scrolling / on mobile field work) */}
      <div className="sticky top-14 lg:top-0 z-30 -mx-4 sm:-mx-6 px-4 sm:px-6 py-2.5 mb-4 bg-background/95 backdrop-blur border-b border-border/80 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => navigate("/inventories")}
              title="Nazad na popise"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm truncate text-foreground">{inv.name}</span>
                <span className="text-[11px] font-mono font-bold text-primary shrink-0">
                  {progress}%
                </span>
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <Progress value={progress} className="h-1.5 flex-1 max-w-[180px] bg-muted" />
                <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                  {formatQty(totalCounted)} / {formatQty(totalExpected)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isEditable && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant={scanning ? "destructive" : "default"}
                  className="h-8 px-2.5 text-xs gap-1.5"
                  onClick={() => {
                    if (scanning) {
                      closeCameraScanner();
                    } else {
                      const isMobileViewport = typeof window !== "undefined" && window.innerWidth < 1024;
                      openCameraScanner(isMobileViewport);
                    }
                  }}
                >
                  {scanning ? <X className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">{scanning ? "Ugasi" : "Kamera"}</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  className="h-8 px-2.5 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => setCompleteOpen(true)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Zaključi</span>
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Mobile View Switcher (Skeniranje vs Lista stavki) */}
        {isEditable && (
          <div className="grid grid-cols-2 gap-1.5 mt-2 lg:hidden">
            <button
              type="button"
              onClick={() => handleSwitchMobilePane("scan")}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                mobilePane === "scan"
                  ? "bg-primary text-primary-foreground border-primary shadow-xs"
                  : "bg-muted/50 text-muted-foreground border-border"
              }`}
            >
              <ScanLine className="h-3.5 w-3.5" />
              Skeniranje
              {sessionTotalScans > 0 && (
                <Badge variant="secondary" className="h-4 px-1 text-[10px] font-mono">
                  {sessionTotalScans}
                </Badge>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMobilePane("list")}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                mobilePane === "list"
                  ? "bg-primary text-primary-foreground border-primary shadow-xs"
                  : "bg-muted/50 text-muted-foreground border-border"
              }`}
            >
              <ListChecks className="h-3.5 w-3.5" />
              Lista ({filteredLines.length})
            </button>
          </div>
        )}
      </div>

      {/* Top Breadcrumb & Action Header */}
      <div className="space-y-4 mb-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className={
                  isOpen
                    ? "bg-amber-500/15 text-amber-500 border-amber-500/30 gap-1.5 font-semibold"
                    : isCompleted
                    ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30 gap-1.5 font-semibold"
                    : "bg-rose-500/15 text-rose-500 border-rose-500/30 font-semibold"
                }
              >
                {isOpen && <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />}
                {isCompleted && <CheckCircle2 className="h-3 w-3" />}
                {isOpen ? "POPIS U TOKU" : isCompleted ? "ZAVRŠEN" : "OTKAZAN"}
              </Badge>

              <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20">
                {inv.type === "regular" ? "Redovni popis" : "Vanredni popis"}
              </Badge>

              {invWorkUnit && (
                <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1 font-medium">
                  <Building2 className="h-3 w-3" />
                  {formatWorkUnitLabel(invWorkUnit)}
                </Badge>
              )}
            </div>

            <h1 className="text-xl md:text-3xl font-bold tracking-tight text-foreground">
              {inv.name}
            </h1>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-1">
              <span className="flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-amber-500" />
                Opseg: <strong>{invWorkUnit ? formatWorkUnitLabel(invWorkUnit) : "Sve radne jedinice"}</strong>
              </span>
              <span className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" />
                Započeto: {formatDateTime(inv.started_at)}
              </span>
              {inv.completed_at && (
                <span className="flex items-center gap-1.5 text-emerald-500 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Zaključeno: {formatDateTime(inv.completed_at)}
                </span>
              )}
            </div>
          </div>

          {/* Header Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Print Official Zapisnik */}
            <Button
              variant="outline"
              size="sm"
              className="gap-2 bg-background/50 shadow-sm"
              onClick={() => setReportOpen(true)}
            >
              <Printer className="h-4 w-4 text-primary" />
              Zapisnik o popisu
            </Button>

            {/* Export CSV */}
            <Button
              variant="outline"
              size="sm"
              className="gap-2 bg-background/50 shadow-sm"
              onClick={() => {
                if (!lines?.length) {
                  toast.error("Nema stavki za izvoz.");
                  return;
                }
                exportCsv(`popis-${inv.name}-${new Date().toISOString().slice(0, 10)}`, lines, [
                  { header: "Šifra", value: (l) => l.assets?.code ?? "" },
                  { header: "Naziv artikla", value: (l) => l.assets?.name ?? "" },
                  { header: "Radna jedinica", value: (l) => l.assets?.work_units ? formatWorkUnitLabel(l.assets.work_units) : "" },
                  { header: "Serijski broj", value: (l) => l.assets?.serial_number ?? "" },
                  { header: "JM", value: (l) => l.assets?.unit ?? "kom" },
                  { header: "Očekivano", value: (l) => formatQty(l.expected_qty ?? 0) },
                  { header: "Popisano", value: (l) => formatQty(l.counted_qty ?? 0) },
                  { header: "Razlika", value: (l) => formatQty(Number(l.counted_qty ?? 0) - Number(l.expected_qty ?? 0)) },
                  {
                    header: "Predlog komisije",
                    value: (l) =>
                      getAuditLineResolution({
                        expectedQty: Number(l.expected_qty ?? 0),
                        countedQty: Number(l.counted_qty ?? 0),
                        assetStatus: l.assets?.status,
                        note: l.note,
                        auditCompleted: isCompleted,
                      }).label,
                  },
                  { header: "Napomena", value: (l) => l.note ?? "" },
                ]);
                toast.success("CSV izveštaj je uspešno preuzet!");
              }}
            >
              <FileDown className="h-4 w-4" />
              CSV
            </Button>

            {/* Cancel Audit Option */}
            {isEditable && (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-rose-500 gap-1.5"
                onClick={() => setCancelDialogOpen(true)}
              >
                <Ban className="h-4 w-4" />
                Otkaži
              </Button>
            )}

            {/* Complete Audit Button */}
            {isEditable && (
              <Button
                size="sm"
                className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-600/20"
                onClick={() => setCompleteOpen(true)}
              >
                <CheckCircle2 className="h-4 w-4" />
                Zaključi popis
              </Button>
            )}
          </div>
        </div>

        {/* Audit Instructions if present */}
        {inv.notes && (
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border text-xs text-muted-foreground flex items-start gap-2.5">
            <MessageSquare className="h-4 w-4 text-primary shrink-0 mt-0.5" />
            <div>
              <strong className="text-foreground font-semibold">Zadatak / Instrukcije komisije: </strong>
              {inv.notes}
            </div>
          </div>
        )}
      </div>

      {/* KPI Stats & Progress Bar (Collapsible compact summary on mobile) */}
      <Card className="glass-card mb-6 overflow-hidden">
        <CardContent className="p-4 sm:p-5 md:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <span className="text-sm font-semibold text-foreground">Realizacija popisa</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-bold text-primary">
                {progress}% ({formatQty(totalCounted)} / {formatQty(totalExpected)})
              </span>
              <button
                type="button"
                onClick={() => setShowMobileStats((v) => !v)}
                className="lg:hidden text-[11px] font-medium text-muted-foreground hover:text-foreground px-2 py-1 rounded border border-border bg-muted/40 cursor-pointer"
              >
                {showMobileStats ? "Sakrij detalje" : "Detalji"}
              </button>
            </div>
          </div>

          <Progress value={progress} className="h-2 bg-muted" />

          {/* Compact 1-line summary on mobile when collapsed */}
          {!showMobileStats && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs lg:hidden pt-0.5">
              <span>
                Popisano: <strong className="font-mono text-emerald-500">{formatQty(totalCounted)}</strong>
              </span>
              <span>
                Manjak: <strong className={`font-mono ${totalMissing > 0 ? "text-rose-500" : "text-foreground"}`}>{formatQty(totalMissing)}</strong>
              </span>
              <span>
                Višak: <strong className={`font-mono ${totalSurplus > 0 ? "text-amber-500" : "text-foreground"}`}>{formatQty(totalSurplus)}</strong>
              </span>
            </div>
          )}

          {/* 4 KPI Metric Tiles (Always shown on lg+, toggleable on mobile) */}
          <div className={`${showMobileStats ? "grid" : "hidden lg:grid"} grid-cols-2 lg:grid-cols-4 gap-3 pt-1`}>
            {/* Očekivano */}
            <div className="p-4 rounded-xl bg-muted/50 border border-border/60">
              <p className="text-xs text-muted-foreground font-medium">Knjigovodstveno (Očekivano)</p>
              <p className="text-xl md:text-2xl font-black text-foreground mt-1">{formatQty(totalExpected)}</p>
            </div>

            {/* Popisano */}
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">Fizički Popisano</p>
              <p className="text-xl md:text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">{formatQty(totalCounted)}</p>
            </div>

            {/* Manjak */}
            <div className={`p-4 rounded-xl border ${totalMissing > 0 ? "bg-rose-500/10 border-rose-500/20" : "bg-muted/50 border-border/60"}`}>
              <p className={`text-xs font-medium ${totalMissing > 0 ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground"}`}>
                Nedostaje (Manjak)
              </p>
              <p className={`text-xl md:text-2xl font-black mt-1 ${totalMissing > 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground"}`}>
                {formatQty(totalMissing)}
              </p>
            </div>

            {/* Višak */}
            <div className={`p-4 rounded-xl border ${totalSurplus > 0 ? "bg-amber-500/10 border-amber-500/20" : "bg-muted/50 border-border/60"}`}>
              <p className={`text-xs font-medium ${totalSurplus > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`}>
                Višak / Nepredviđeno
              </p>
              <p className={`text-xl md:text-2xl font-black mt-1 ${totalSurplus > 0 ? "text-amber-600 dark:text-amber-400" : "text-foreground"}`}>
                {formatQty(totalSurplus)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Dual Scanner & Quick Entry Bar (Only when audit is open and user has permission; hidden on mobile when viewing List pane) */}
      {isEditable && (
        <div className={`space-y-4 mb-6 ${mobilePane === "list" ? "hidden lg:block" : "block"}`}>
          <Card className="glass-card border-primary/30">
            <CardContent className="p-3.5 sm:p-4 md:p-5 space-y-3">
              {/* Mobile-First Camera HUD Launcher */}
              <div className="lg:hidden space-y-2">
                <Button
                  type="button"
                  onClick={() => openCameraScanner(true)}
                  className="w-full h-12 text-sm font-bold gap-2.5 shadow-lg shadow-primary/20"
                >
                  <Maximize2 className="h-4 w-4" />
                  Fullscreen Kamera (HUD skener)
                </Button>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={scanning && !scannerFullscreen ? "destructive" : "secondary"}
                    onClick={() => (scanning && !scannerFullscreen ? closeCameraScanner() : openCameraScanner(false))}
                    className="h-10 text-xs gap-1.5"
                  >
                    {scanning && !scannerFullscreen ? <X className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5 text-primary" />}
                    {scanning && !scannerFullscreen ? "Ugasi kameru" : "Kamera u prozoru"}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setAddAssetOpen(true)}
                    className="h-10 text-xs gap-1.5"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Vanredna stavka
                  </Button>
                </div>
              </div>

              {/* Desktop Row (Laser Barcode + Camera + Fullscreen + Unlisted) */}
              <div className="hidden lg:flex items-center gap-3">
                <form onSubmit={handleBarcodeSubmit} className="flex-1 flex items-center gap-2">
                  <div className="relative flex-1">
                    <Barcode className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-primary" />
                    <Input
                      ref={barcodeInputRef}
                      value={barcodeInput}
                      onChange={(e) => setBarcodeInput(e.target.value)}
                      placeholder="Skeniraj ili unesi šifru / barkod artikla (Enter)..."
                      className="pl-11 h-11 bg-background text-sm font-mono tracking-wider border-primary/40 focus-visible:ring-primary"
                    />
                  </div>
                  <Button type="submit" className="h-11 px-5 gap-2 shrink-0 font-medium" disabled={!barcodeInput.trim() || scanMut.isPending}>
                    <Check className="h-4 w-4" />
                    Potvrdi unos
                  </Button>
                </form>

                <Button
                  variant={scanning ? "destructive" : "secondary"}
                  onClick={() => (scanning ? closeCameraScanner() : openCameraScanner(false))}
                  className="h-11 gap-2 shrink-0"
                >
                  {scanning ? <X className="h-4 w-4" /> : <Camera className="h-4 w-4 text-primary" />}
                  {scanning ? "Ugasi kameru" : "Kamera skener"}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => openCameraScanner(true)}
                  className="h-11 gap-2 shrink-0"
                  title="Otvori kameru preko celog ekrana sa HUD prikazom"
                >
                  <Maximize2 className="h-4 w-4 text-primary" />
                  HUD
                </Button>

                <Button
                  variant="outline"
                  onClick={() => setAddAssetOpen(true)}
                  className="h-11 gap-2 shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Vanredna stavka
                </Button>
              </div>

              {/* Manual Search & Count (For Equipment Without QR Stickers) */}
              <div className="pt-3 border-t border-border/60 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={manualSearchQuery}
                      onChange={(e) => setManualSearchQuery(e.target.value)}
                      placeholder="Ručni popis bez QR koda: pretraži opremu po nazivu, šifri, S/N ili RJ..."
                      className="pl-10 pr-9 h-10 bg-background/80 text-sm"
                    />
                    {manualSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setManualSearchQuery("")}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                        title="Obriši pretragu"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setMarkManualWithoutQr((v) => !v)}
                    className={`px-3 h-9 sm:h-10 rounded-md text-xs font-medium border transition flex items-center gap-1.5 shrink-0 cursor-pointer ${
                      markManualWithoutQr
                        ? "bg-primary/10 border-primary/30 text-primary"
                        : "bg-background/60 border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Obeleži u izveštaju kao „Ručno (bez QR)”
                  </button>
                </div>

                {manualSearchQuery.trim().length >= 2 && (
                  <div className="rounded-xl border border-border/70 bg-muted/25 p-2.5 space-y-2 max-h-80 overflow-y-auto">
                    {manualSearchMatches.length === 0 ? (
                      <p className="text-xs text-center text-muted-foreground py-3">
                        {searchingAssets
                          ? "Pretraga kataloga opreme..."
                          : "Nema pronađene opreme koja odgovara pretrazi."}
                      </p>
                    ) : (
                      manualSearchMatches.map((item) => renderQuickEntryResultRow(item))
                    )}
                  </div>
                )}
              </div>

              {/* Compact Mobile USB / Bluetooth Laser Scanner Input */}
              <form onSubmit={handleBarcodeSubmit} className="lg:hidden pt-2 border-t border-border/50 flex items-center gap-2">
                <div className="relative flex-1">
                  <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    placeholder="Ručni unos šifre ili BT barkod čitač..."
                    className="pl-9 h-9 bg-background/60 text-xs font-mono"
                  />
                </div>
                <Button type="submit" size="sm" variant="secondary" className="h-9 px-3 text-xs shrink-0" disabled={!barcodeInput.trim() || scanMut.isPending}>
                  Potvrdi
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Continuous Camera Scanner & Live Session HUD */}
          {scanning && (
            <Card className="glass-card overflow-hidden animate-in fade-in zoom-in-95 duration-200 border-primary/40">
              <CardContent className="p-4 sm:p-6 space-y-4">
                {/* Top Controls: Continuous Mode Toggle + Batch Limit Selector */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border/60">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setContinuousMode((v) => !v);
                        setScanPaused(false);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition flex items-center gap-1.5 cursor-pointer ${
                        continuousMode
                          ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                          : "bg-muted border-border text-muted-foreground"
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${continuousMode ? "bg-emerald-500 animate-pulse" : "bg-slate-400"}`} />
                      {continuousMode ? "Kontinuirano skeniranje: UKLJUČENO" : "Režim: 1 sken pa pauza"}
                    </button>

                    {continuousMode && (
                      <div className="flex items-center gap-1 bg-muted/60 border border-border rounded-lg p-0.5 text-[11px]">
                        <span className="px-2 text-muted-foreground font-medium">Limit serije:</span>
                        {[
                          { val: 25, label: "25" },
                          { val: 50, label: "50" },
                          { val: 100, label: "100" },
                          { val: 0, label: "Bez" },
                        ].map((opt) => (
                          <button
                            key={opt.val}
                            type="button"
                            onClick={() => {
                              setBatchLimit(opt.val);
                              if (opt.val === 0 || sessionTotalScans < opt.val) {
                                setScanPaused(false);
                              }
                            }}
                            className={`px-2 py-1 rounded-md font-mono font-bold transition cursor-pointer ${
                              batchLimit === opt.val
                                ? "bg-primary text-primary-foreground shadow-xs"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs gap-1.5"
                      onClick={() => setScanPaused((p) => !p)}
                    >
                      {scanPaused ? <Play className="h-3.5 w-3.5 text-emerald-500" /> : <Pause className="h-3.5 w-3.5 text-amber-500" />}
                      {scanPaused ? "Nastavi" : "Pauziraj"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2.5 text-xs"
                      onClick={() => {
                        setScanning(false);
                        setScannerFullscreen(false);
                      }}
                    >
                      <X className="h-3.5 w-3.5 mr-1" /> Zatvori
                    </Button>
                  </div>
                </div>

                {/* Main Split: Camera Viewfinder + Live Scanned Counter & Feed */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left: Camera Viewport */}
                  <div className="lg:col-span-6 space-y-2.5">
                    <div className="rounded-2xl overflow-hidden border border-border shadow-xl">
                      <CameraScanner
                        onScan={handleCameraScan}
                        autoStart={true}
                        paused={scanPaused}
                        fullscreen={scannerFullscreen}
                        onToggleFullscreen={() => setScannerFullscreen((f) => !f)}
                        lastScannedLabel={lastScannedLabel}
                        muteAudioFeedback={true}
                        fullscreenHud={
                          <div className="h-full flex flex-col justify-between p-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
                            {/* Top Glass Status Capsule (leaves right-16 clear for camera hardware rail) */}
                            <div className="mr-14 pointer-events-auto">
                              <div className="bg-slate-950/75 backdrop-blur-xl border border-white/15 rounded-2xl px-3 py-2 text-white shadow-xl space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className={`w-2 h-2 rounded-full shrink-0 ${
                                        scanPaused ? "bg-amber-400" : "bg-emerald-400 animate-pulse"
                                      }`}
                                    />
                                    <span className="text-xs font-bold truncate">{inv.name}</span>
                                  </div>
                                  <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-white/10 text-emerald-300 shrink-0">
                                    Serija: {sessionTotalScans}
                                    {batchLimit > 0 ? `/${batchLimit}` : ""}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <div className="flex-1 h-1.5 rounded-full bg-white/15 overflow-hidden">
                                    <div
                                      className="h-full bg-emerald-400 transition-all duration-300"
                                      style={{ width: `${progress}%` }}
                                    />
                                  </div>
                                  <span className="text-[10px] font-mono text-white/80 shrink-0">
                                    {progress}% · {formatQty(totalCounted)}/{formatQty(totalExpected)}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Bottom Stack: Alerts + Scanned Equipment Graphical HUD */}
                            <div className="space-y-2 pointer-events-auto">
                              {scanErrorMsg && (
                                <div className="bg-rose-950/90 backdrop-blur-md border border-rose-400/40 rounded-xl px-3 py-2 text-xs text-rose-100 flex items-center justify-between gap-2 shadow-lg">
                                  <span className="truncate">{scanErrorMsg}</span>
                                  <button
                                    type="button"
                                    onClick={() => setScanErrorMsg(null)}
                                    className="p-1 text-rose-200 hover:text-white cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}

                              {scanPaused && (
                                <div className="bg-amber-950/90 backdrop-blur-md border border-amber-400/40 rounded-xl px-3 py-2 text-xs text-amber-100 flex items-center justify-between gap-2 shadow-lg">
                                  <span className="font-semibold truncate">
                                    {batchLimit > 0 && sessionTotalScans >= batchLimit
                                      ? `Serija završena (${sessionTotalScans}/${batchLimit})`
                                      : "Skener pauziran"}
                                  </span>
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={
                                      batchLimit > 0 && sessionTotalScans >= batchLimit
                                        ? handleStartNextBatch
                                        : () => setScanPaused(false)
                                    }
                                    className="h-8 px-3 text-xs bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold gap-1 shrink-0"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    {batchLimit > 0 && sessionTotalScans >= batchLimit ? "Nova serija" : "Nastavi"}
                                  </Button>
                                </div>
                              )}

                              {/* Scanned Equipment HUD Card */}
                              <div className="bg-slate-950/85 backdrop-blur-xl border border-white/15 rounded-2xl p-3 text-white shadow-2xl space-y-2.5">
                                {sessionItems[0] ? (
                                  (() => {
                                    const latest = sessionItems[0];
                                    const itemPct =
                                      latest.expectedQty > 0
                                        ? Math.min(100, Math.round((latest.totalCounted / latest.expectedQty) * 100))
                                        : 100;
                                    return (
                                      <div className="space-y-2 border-l-4 border-emerald-400 pl-2.5">
                                        <div className="flex items-start justify-between gap-2">
                                          <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 text-[11px] font-mono">
                                              <span className="font-bold text-cyan-300">{latest.code}</span>
                                              <span className="text-white/50">· {latest.lastScannedAt}</span>
                                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300 font-bold text-[10px]">
                                                +{latest.sessionCount}x
                                              </span>
                                            </div>
                                            <div className="font-bold text-sm text-white leading-snug line-clamp-2 mt-0.5">
                                              {latest.name}
                                            </div>
                                          </div>
                                          <div className="text-right font-mono shrink-0">
                                            <div className="text-sm font-black text-emerald-400">
                                              {formatQty(latest.totalCounted)}
                                              {latest.expectedQty > 0 && (
                                                <span className="text-white/60 font-normal">/{formatQty(latest.expectedQty)}</span>
                                              )}
                                            </div>
                                            <div className="text-[10px] text-white/50 uppercase">{latest.unit}</div>
                                          </div>
                                        </div>

                                        <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                                          <div
                                            className={`h-full transition-all duration-300 ${
                                              latest.totalCounted > latest.expectedQty && latest.expectedQty > 0
                                                ? "bg-amber-400"
                                                : "bg-emerald-400"
                                            }`}
                                            style={{ width: `${itemPct}%` }}
                                          />
                                        </div>

                                        <div className="flex items-center justify-between gap-1.5 pt-0.5">
                                          <div className="flex items-center gap-1.5">
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="secondary"
                                              className="h-8 px-2.5 text-xs bg-white/10 hover:bg-rose-500/30 text-white border border-white/15"
                                              onClick={() => handleSessionStep(latest, -1)}
                                            >
                                              <Minus className="h-3.5 w-3.5 mr-0.5" /> 1
                                            </Button>
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="secondary"
                                              className="h-8 px-2.5 text-xs bg-white/10 hover:bg-emerald-500/30 text-white border border-white/15"
                                              onClick={() => handleSessionStep(latest, 1)}
                                            >
                                              <Plus className="h-3.5 w-3.5 mr-0.5" /> 1
                                            </Button>
                                          </div>

                                          {latest.expectedQty > 1 && latest.totalCounted < latest.expectedQty && (
                                            <Button
                                              type="button"
                                              size="sm"
                                              className="h-8 px-2.5 text-xs bg-primary text-primary-foreground font-semibold"
                                              onClick={() => handleSessionMatch(latest)}
                                            >
                                              <Check className="h-3.5 w-3.5 mr-1" />
                                              Sravni ({formatQty(latest.expectedQty)})
                                            </Button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })()
                                ) : (
                                  <div className="text-center py-1.5 text-xs text-white/75">
                                    Uperite kameru u QR kod — skenirana oprema i stanje pojaviće se ovde uživo.
                                  </div>
                                )}

                                {/* Expandable Recent Scanned History inside HUD */}
                                {hudExpanded && sessionItems.length > 1 && (
                                  <div className="max-h-32 overflow-y-auto border-t border-white/15 pt-2 divide-y divide-white/10 text-[11px]">
                                    {sessionItems.slice(1, 15).map((it) => (
                                      <div key={it.assetId} className="py-1.5 flex items-center justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                          <span className="font-mono text-cyan-300 font-semibold mr-1.5">{it.code}</span>
                                          <span className="text-white/90 truncate">{it.name}</span>
                                        </div>
                                        <span className="font-mono text-emerald-300 font-bold shrink-0">
                                          {formatQty(it.totalCounted)}
                                          {it.expectedQty > 0 ? `/${formatQty(it.expectedQty)}` : ""}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                {/* Bottom Controls Bar */}
                                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-white/15">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setContinuousMode((v) => !v);
                                        setScanPaused(false);
                                      }}
                                      className={`px-2.5 h-8 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                                        continuousMode
                                          ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-300"
                                          : "bg-white/10 border-white/15 text-white/80"
                                      }`}
                                    >
                                      {continuousMode ? "Kontinuirano" : "1-po-1"}
                                    </button>

                                    {sessionItems.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => setHudExpanded((e) => !e)}
                                        className="px-2.5 h-8 rounded-lg text-[11px] font-semibold bg-white/10 hover:bg-white/15 border border-white/15 text-white flex items-center gap-1 cursor-pointer"
                                      >
                                        {hudExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                                        Lista ({sessionItems.length})
                                      </button>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      className="h-8 px-2.5 text-[11px] bg-white/10 hover:bg-white/20 text-white border border-white/15"
                                      onClick={() => setScanPaused((p) => !p)}
                                    >
                                      {scanPaused ? <Play className="h-3 w-3 mr-1 text-emerald-400" /> : <Pause className="h-3 w-3 mr-1 text-amber-400" />}
                                      {scanPaused ? "Nastavi" : "Pauza"}
                                    </Button>

                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="destructive"
                                      className="h-8 px-2.5 text-[11px]"
                                      onClick={closeCameraScanner}
                                    >
                                      <X className="h-3.5 w-3.5 mr-0.5" /> Zatvori
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        }
                      />
                    </div>

                    {scanPaused && (
                      <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-semibold">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>
                            {batchLimit > 0 && sessionTotalScans >= batchLimit
                              ? `Serija završena (${sessionTotalScans}/${batchLimit} skenova).`
                              : "Skener je pauziran."}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          onClick={
                            batchLimit > 0 && sessionTotalScans >= batchLimit
                              ? handleStartNextBatch
                              : () => setScanPaused(false)
                          }
                          className="h-7 text-xs gap-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {batchLimit > 0 && sessionTotalScans >= batchLimit
                            ? "Nova serija (nastavi)"
                            : "Nastavi skeniranje"}
                        </Button>
                      </div>
                    )}

                    {scanErrorMsg && (
                      <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-400 font-medium">
                        {scanErrorMsg}
                      </div>
                    )}
                  </div>

                  {/* Right: Live Session Info — What & How Much Has Been Scanned */}
                  <div className="lg:col-span-6 space-y-3">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                        <div className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400">
                          Skenirano u seriji
                        </div>
                        <div className="text-xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {sessionTotalScans}
                          {batchLimit > 0 ? <span className="text-xs font-semibold text-muted-foreground"> / {batchLimit}</span> : null}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-primary/10 border border-primary/20">
                        <div className="text-[10px] uppercase font-bold text-primary">
                          Različitih artikala
                        </div>
                        <div className="text-xl font-black font-mono text-primary mt-0.5">
                          {sessionItems.length}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-muted/60 border border-border">
                        <div className="text-[10px] uppercase font-bold text-muted-foreground">
                          Ukupno u popisu
                        </div>
                        <div className="text-xl font-black font-mono text-foreground mt-0.5">
                          {formatQty(totalCounted)} <span className="text-xs font-normal">/ {formatQty(totalExpected)}</span>
                        </div>
                      </div>
                    </div>

                    {batchLimit > 0 && (
                      <Progress
                        value={Math.min(100, Math.round((sessionTotalScans / batchLimit) * 100))}
                        className="h-2 bg-muted"
                      />
                    )}

                    <div className="border border-border rounded-xl overflow-hidden bg-background/60">
                      <div className="px-3 py-2 bg-muted/50 border-b border-border flex items-center justify-between text-xs font-semibold">
                        <span>Poslednje skenirano u sesiji</span>
                        {sessionItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSessionItems([]);
                              setSessionTotalScans(0);
                              setLastScannedLabel(null);
                            }}
                            className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            Očisti listu sesije
                          </button>
                        )}
                      </div>
                      <div className="max-h-72 overflow-y-auto divide-y divide-border/60">
                        {!sessionItems.length ? (
                          <div className="p-6 text-center text-xs text-muted-foreground">
                            Uperite kameru u QR kod artikla — svaki uspešan sken automatski se evidentira ovde i ostaje spreman za sledeći artikal.
                          </div>
                        ) : (
                          sessionItems.map((it, idx) => (
                            <div
                              key={it.assetId}
                              className={`p-2.5 px-3 flex items-center justify-between gap-2 text-xs ${
                                idx === 0 ? "bg-emerald-500/10" : ""
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono font-bold text-primary">{it.code}</span>
                                  <span className="text-[10px] text-muted-foreground font-mono">
                                    · {it.lastScannedAt}
                                  </span>
                                </div>
                                <div className="font-semibold text-foreground truncate">{it.name}</div>
                                <div className="text-[11px] text-muted-foreground font-mono">
                                  Sesija: <strong className="text-emerald-600 dark:text-emerald-400">+{it.sessionCount}x</strong> · Ukupno popisano:{" "}
                                  <strong className="text-foreground">
                                    {formatQty(it.totalCounted)}
                                    {it.expectedQty > 0 ? ` / ${formatQty(it.expectedQty)} ${it.unit}` : ` ${it.unit}`}
                                  </strong>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {it.expectedQty > 1 && it.totalCounted < it.expectedQty && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2 text-[11px] text-primary border-primary/30 hover:bg-primary/10"
                                    title="Potvrdi celu očekivanu količinu"
                                    onClick={() => handleSessionMatch(it)}
                                  >
                                    Sravni ({formatQty(it.expectedQty)})
                                  </Button>
                                )}

                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 px-2 text-xs text-rose-500 hover:bg-rose-500/10 shrink-0"
                                  title="Umanji za 1 ako je slučajno duplirano"
                                  onClick={() => handleSessionStep(it, -1)}
                                >
                                  <Minus className="h-3.5 w-3.5 mr-0.5" /> 1
                                </Button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Items Table Card with Filters (hidden on mobile when viewing Scan pane) */}
      <Card className={`glass-card ${isEditable && mobilePane === "scan" ? "hidden lg:block" : "block"}`}>
        <CardContent className="p-4 sm:p-5 md:p-6 space-y-4">
          {/* Table Toolbar */}
          <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3 border-b border-border/60 pb-4">
            {/* Status Filter Tabs (scrollable on narrow phones) */}
            <Tabs
              value={filterTab}
              onValueChange={(v) => setFilterTab(v as typeof filterTab)}
              className="w-full xl:w-auto overflow-x-auto"
            >
              <TabsList className="inline-flex w-max min-w-full xl:w-auto h-auto p-1">
                <TabsTrigger value="all" className="text-xs px-2.5 py-1.5">
                  Sve ({lines?.length || 0})
                </TabsTrigger>
                <TabsTrigger value="uncounted" className="gap-1 text-xs px-2.5 py-1.5">
                  Nepopisano
                  {uncountedLinesCount > 0 && (
                    <Badge variant="secondary" className="h-4 px-1 text-[10px] bg-slate-500/20 text-foreground border-none font-bold">
                      {uncountedLinesCount}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="missing" className="gap-1 text-xs px-2.5 py-1.5">
                  Manjak
                  {missingLinesCount > 0 && (
                    <Badge variant="secondary" className="h-4 px-1 text-[10px] bg-rose-500/20 text-rose-500 border-none font-bold">
                      {missingLinesCount}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="found" className="gap-1 text-xs px-2.5 py-1.5">
                  U redu
                  {foundLinesCount > 0 && (
                    <Badge variant="secondary" className="h-4 px-1 text-[10px] bg-emerald-500/20 text-emerald-500 border-none font-bold">
                      {foundLinesCount}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="surplus" className="gap-1 text-xs px-2.5 py-1.5">
                  Višak
                  {surplusLinesCount > 0 && (
                    <Badge variant="secondary" className="h-4 px-1 text-[10px] bg-amber-500/20 text-amber-500 border-none font-bold">
                      {surplusLinesCount}
                    </Badge>
                  )}
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              {availableWorkUnits.length > 0 && (
                <button
                  type="button"
                  onClick={() => setGroupByWorkUnit((v) => !v)}
                  className={`px-2.5 h-9 rounded-md text-xs font-medium border transition flex items-center gap-1.5 shrink-0 cursor-pointer ${
                    groupByWorkUnit
                      ? "bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-400"
                      : "bg-background/50 border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5" />
                  Grupiši po RJ
                </button>
              )}

              {availableWorkUnits.length > 1 && (
                <Select value={workUnitFilter} onValueChange={setWorkUnitFilter}>
                  <SelectTrigger className="w-full sm:w-44 bg-background/50 h-9 shrink-0">
                    <SelectValue placeholder="Sve RJ" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Sve RJ</SelectItem>
                    {availableWorkUnits.map((wu) => (
                      <SelectItem key={wu.id} value={wu.id}>
                        {formatWorkUnitLabel(wu)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {/* Search Input */}
              <div className="relative flex-1 sm:w-60">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Filtriraj stavke (naziv, šifra, RJ)..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 bg-background/50 h-9"
                />
              </div>
            </div>
          </div>

          {/* Table Content */}
          {linesLoading ? (
            <div className="p-12 text-center text-muted-foreground">Učitavanje stavki...</div>
          ) : !filteredLines.length ? (
            <div className="p-12 text-center space-y-3">
              <PackageSearch className="h-10 w-10 text-muted-foreground mx-auto" />
              <p className="text-sm font-semibold text-foreground">Nema stavki koje odgovaraju zadatom filteru</p>
              <p className="text-xs text-muted-foreground">Pokušaj da promeniš pretragu ili izabereš tab „Sve”.</p>
            </div>
          ) : showGroupedByWu ? (
            <div className="space-y-4">
              {groupedWorkUnits.map((grp) => {
                const isCollapsed = !!collapsedGroups[grp.key];
                const grpPercent =
                  grp.items.length > 0
                    ? Math.round((grp.matchedItems / grp.items.length) * 100)
                    : 100;

                return (
                  <div
                    key={grp.key}
                    className="border border-border/80 rounded-xl overflow-hidden bg-background/40"
                  >
                    {/* Collapsible RJ Header */}
                    <button
                      type="button"
                      onClick={() => handleToggleGroup(grp.key)}
                      className="w-full px-4 py-3 bg-muted/50 hover:bg-muted/80 transition flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer border-b border-border/60"
                    >
                      <div className="flex items-center gap-2">
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-primary shrink-0" />
                        )}
                        <Building2 className="h-4 w-4 text-amber-500 shrink-0" />
                        <span className="font-bold text-sm text-foreground">{grp.label}</span>
                        <Badge variant="secondary" className="text-[11px] font-mono">
                          {grp.items.length} stavki
                        </Badge>
                      </div>

                      <div className="flex items-center gap-3 text-xs font-mono">
                        <span className="text-muted-foreground">
                          Sravnjeno:{" "}
                          <strong className="text-foreground">
                            {grp.matchedItems}/{grp.items.length}
                          </strong>{" "}
                          ({grpPercent}%)
                        </span>
                        <span className="hidden sm:inline text-muted-foreground">
                          Količina:{" "}
                          <strong className="text-emerald-600 dark:text-emerald-400">
                            {formatQty(grp.countedSum)}
                          </strong>{" "}
                          / {formatQty(grp.expectedSum)}
                        </span>
                      </div>
                    </button>

                    {!isCollapsed && (
                      <div className="divide-y divide-border/60">
                        <div className="hidden lg:grid grid-cols-12 gap-4 px-5 py-2.5 text-[11px] font-semibold text-muted-foreground bg-muted/20 uppercase tracking-wider">
                          <div className="col-span-2">Šifra / ID</div>
                          <div className="col-span-4">Naziv Artikla & Detalji</div>
                          <div className="col-span-2">Knjigovodstveno</div>
                          <div className="col-span-2 text-center">Fizički Popisano</div>
                          <div className="col-span-2 text-right">Status / Akcija</div>
                        </div>
                        {grp.items.map((l) => (
                          <AuditLineRow
                            key={l.id}
                            line={l}
                            isEditable={isEditable}
                            isUpdating={updateQtyMut.isPending}
                            onUpdateQty={handleUpdateQty}
                            onEditNote={setEditingNoteLine}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="border border-border/70 rounded-xl overflow-hidden divide-y divide-border/60">
                {/* Header row */}
                <div className="hidden lg:grid grid-cols-12 gap-4 px-5 py-3 text-xs font-semibold text-muted-foreground bg-muted/40 uppercase tracking-wider">
                  <div className="col-span-2">Šifra / ID</div>
                  <div className="col-span-4">Naziv Artikla & Detalji</div>
                  <div className="col-span-2">Knjigovodstveno</div>
                  <div className="col-span-2 text-center">Fizički Popisano</div>
                  <div className="col-span-2 text-right">Status / Akcija</div>
                </div>

                {/* Paginated Rows */}
                {visibleFlatLines.map((l) => (
                  <AuditLineRow
                    key={l.id}
                    line={l}
                    isEditable={isEditable}
                    isUpdating={updateQtyMut.isPending}
                    onUpdateQty={handleUpdateQty}
                    onEditNote={setEditingNoteLine}
                  />
                ))}
              </div>

              {remainingFlatCount > 0 && (
                <div className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setVisibleLimit((n) => n + 60)}
                    className="gap-2"
                  >
                    Prikaži još ({remainingFlatCount} preostalo)
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* MODAL: Printable Official Zapisnik */}
      <InventoryPrintReport
        open={reportOpen}
        onOpenChange={setReportOpen}
        inventory={{
          id: inv.id,
          name: inv.name,
          type: inv.type,
          status: inv.status,
          started_at: inv.started_at,
          completed_at: inv.completed_at,
          notes: inv.notes,
          work_units: invWorkUnit,
        }}
        lines={lines || []}
      />

      {/* MODAL: Cancel Audit Confirmation */}
      <AlertDialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Otkazivanje popisa</AlertDialogTitle>
            <AlertDialogDescription>
              Da li ste sigurni da želite da otkažete popis „{inv.name}”? Status popisa biće promenjen u OTKAZAN i neće se moći menjati.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Nazad</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => cancelMut.mutate()}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              Potvrdi otkazivanje
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* MODAL: Complete Audit Confirmation & Auto-Reconciliation */}
      <Dialog open={completeOpen} onOpenChange={setCompleteOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              Zaključivanje popisa opreme
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 text-sm">
            <p className="text-muted-foreground">
              Pre zaključivanja, pregledaj rekapitulaciju utvrđenog stanja:
            </p>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-3 rounded-lg bg-muted/60 border border-border">
                <div className="text-[10px] text-muted-foreground uppercase font-bold">Popisano</div>
                <div className="text-base font-black text-emerald-500 mt-0.5">{formatQty(totalCounted)}</div>
              </div>
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20">
                <div className="text-[10px] text-rose-500 uppercase font-bold">Manjak</div>
                <div className="text-base font-black text-rose-500 mt-0.5">{formatQty(totalMissing)}</div>
              </div>
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
                <div className="text-[10px] text-amber-500 uppercase font-bold">Višak</div>
                <div className="text-base font-black text-amber-500 mt-0.5">{formatQty(totalSurplus)}</div>
              </div>
            </div>

            {uncountedLinesCount > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
                <div>
                  <strong className="font-bold">Pažnja: {uncountedLinesCount} stavki nije popisano (stanje 0).</strong>
                  <p className="text-[11px] opacity-90 mt-0.5">
                    Nepopisani artikli se nikada ne brišu niti uklanjaju sa stanja — ostaju evidentirani u katalogu dok komisija ne odluči o otpisu.
                  </p>
                </div>
              </div>
            )}

            {unexplainedMissingLinesCount > 0 && (
              <div className="flex items-start space-x-3 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20">
                <Checkbox
                  id="propose-writeoff"
                  checked={proposeWriteOff}
                  onCheckedChange={(c) => setProposeWriteOff(!!c)}
                />
                <div className="grid gap-1 leading-none">
                  <label htmlFor="propose-writeoff" className="text-xs font-bold text-foreground cursor-pointer">
                    Predloži nedostajuću opremu za otpis / rashodovanje u zapisniku
                  </label>
                  <p className="text-[11px] text-muted-foreground">
                    Za {unexplainedMissingLinesCount} stavki sa manjkom (koje nisu na reversu ili servisu) biće upisan predlog za otpis u izveštaj popisa radi odluke komisije i knjigovodstva.
                  </p>
                </div>
              </div>
            )}

            {surplusLinesCount > 0 && (
              <div className="flex items-start space-x-3 p-3.5 rounded-xl bg-primary/10 border border-primary/20">
                <Checkbox
                  id="reconcile-surplus"
                  checked={reconcileSurpluses}
                  onCheckedChange={(c) => setReconcileSurpluses(!!c)}
                />
                <div className="grid gap-1 leading-none">
                  <label htmlFor="reconcile-surplus" className="text-xs font-bold text-foreground cursor-pointer">
                    Uskladi pronađene viškove u katalogu opreme
                  </label>
                  <p className="text-[11px] text-muted-foreground">
                    Povećaće količinu na kartonu za {surplusLinesCount} stavki gde je fizički pronađeno više od očekivanog stanja.
                  </p>
                </div>
              </div>
            )}

            <p className="text-xs text-muted-foreground italic">
              Nakon zaključivanja, podaci postaju trajno arhivirani i ne mogu se više menjati.
            </p>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setCompleteOpen(false)}>
              Nazad
            </Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2"
              onClick={() => completeMut.mutate()}
              disabled={completeMut.isPending}
            >
              <CheckCircle2 className="h-4 w-4" />
              {completeMut.isPending ? "Zaključivanje..." : "Potvrdi i zaključi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL: Add Unlisted Asset */}
      <Dialog open={addAssetOpen} onOpenChange={setAddAssetOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-primary" />
              Dodaj vanrednu stavku u popis
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Pretraži artikal po nazivu, šifri ili serijskom broju</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="npr. Mikrofon Shure, KABL-01..."
                  value={assetSearchQuery}
                  onChange={(e) => setAssetSearchQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>

            <div className="max-h-60 overflow-y-auto space-y-2 border border-border/70 rounded-xl p-2 bg-muted/20">
              {searchingAssets ? (
                <p className="text-xs text-center text-muted-foreground py-4">Pretraga baze...</p>
              ) : !searchableAssets?.length ? (
                <p className="text-xs text-center text-muted-foreground py-4">
                  {assetSearchQuery.trim().length < 2
                    ? "Unesi najmanje 2 slova za pretragu..."
                    : "Nema pronađenih artikala."}
                </p>
              ) : (
                searchableAssets.map((a) => {
                  const existing = lineByAssetId.get(a.id);
                  const wu = (a as unknown as { work_units?: { code: string; name: string } | null }).work_units;
                  return renderQuickEntryResultRow({
                    id: a.id,
                    code: a.code,
                    name: a.name,
                    serial_number: a.serial_number,
                    unit: a.unit || "kom",
                    workUnitLabel: wu ? formatWorkUnitLabel(wu) : null,
                    inAudit: !!existing,
                    expected: Number(existing?.expected_qty || 0),
                    counted: Number(existing?.counted_qty || 0),
                  });
                })
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setAddAssetOpen(false)}>
              Zatvori
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL: Edit Item Note */}
      {editingNoteLine && (
        <Dialog open={!!editingNoteLine} onOpenChange={(open) => !open && setEditingNoteLine(null)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="text-base flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-primary" />
                Napomena za stavku
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-3 py-2 text-xs">
              <p className="font-semibold text-foreground">{editingNoteLine.name}</p>
              <Input
                placeholder="npr. Predlog za otpis / rashodovanje, oštećeno..."
                value={editingNoteLine.note}
                onChange={(e) =>
                  setEditingNoteLine({ ...editingNoteLine, note: e.target.value })
                }
              />
              <div className="flex flex-wrap gap-1.5">
                {[
                  "Predlog za otpis / rashodovanje",
                  "Naknadno proveriti",
                  "Na događaju / kod zakupca",
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setEditingNoteLine({ ...editingNoteLine, note: preset })
                    }
                    className="px-2 py-1 rounded-md text-[11px] bg-muted hover:bg-accent border border-border text-muted-foreground hover:text-foreground transition cursor-pointer"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setEditingNoteLine(null)}>
                Odustani
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  saveNoteMut.mutate({ lineId: editingNoteLine.id, note: editingNoteLine.note })
                }
                disabled={saveNoteMut.isPending}
              >
                Sačuvaj
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </PageContainer>
  );
}
