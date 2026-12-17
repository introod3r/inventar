import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Fragment, useMemo, useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageContainer, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { AssetStatusBadge, ASSET_STATUS_LABEL } from "@/components/common/StatusBadge";
import {
  Plus,
  Search,
  Package,
  Printer,
  X,
  FileDown,
  Upload,
  CheckCircle2,
  ChevronUp,
  ChevronDown,
  LayoutGrid,
  List as ListIcon,
  Camera,
  MoreHorizontal,
  MoreVertical,
  ShoppingCart,
  Copy,
  Building2,
  Trash2,
} from "lucide-react";
import { formatRSD, formatDate } from "@/lib/format";
import { useAuth } from "@/features/auth/use-auth";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import type { Database } from "@/integrations/supabase/types";
import { type QrItem } from "@/lib/qr-print";
import { exportCsv } from "@/lib/csv";
import { toast } from "sonner";
import { ImportAssetsDialog } from "@/components/assets/ImportAssetsDialog";
import { PrintQrDialog } from "@/components/assets/PrintQrDialog";
import { CameraScanner } from "@/components/scanner/CameraScanner";
import { useScanCart } from "@/features/cart/use-scan-cart";
import {
  WorkUnitDialog,
  formatWorkUnitLabel,
  type WorkUnitItem,
} from "@/components/assets/WorkUnitDialog";

type AssetStatus = Database["public"]["Enums"]["asset_status"];
const STATUSES: AssetStatus[] = [
  "available",
  "reserved",
  "at_event",
  "in_transit",
  "returned",
  "damaged",
  "in_service",
  "written_off",
];

const STATUS_CONFIG: Record<
  AssetStatus,
  { label: string; dot: string; text: string; bg: string }
> = {
  available: {
    label: "DOSTUPNO",
    dot: "bg-emerald-500 dark:bg-emerald-400",
    text: "text-emerald-700 dark:text-emerald-400",
    bg: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:border-emerald-500/40 dark:text-emerald-300",
  },
  at_event: {
    label: "NA DOGAĐAJU",
    dot: "bg-blue-500 dark:bg-blue-400",
    text: "text-blue-700 dark:text-blue-400",
    bg: "bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/80 dark:border-blue-500/40 dark:text-blue-300",
  },
  in_service: {
    label: "NA SERVISU",
    dot: "bg-rose-500 dark:bg-rose-400",
    text: "text-rose-700 dark:text-rose-400",
    bg: "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/80 dark:border-rose-500/40 dark:text-rose-300",
  },
  in_transit: {
    label: "U TRANSPORTU",
    dot: "bg-purple-500 dark:bg-purple-400",
    text: "text-purple-700 dark:text-purple-400",
    bg: "bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/80 dark:border-purple-500/40 dark:text-purple-300",
  },
  damaged: {
    label: "OŠTEĆENO",
    dot: "bg-amber-500 dark:bg-amber-400",
    text: "text-amber-800 dark:text-amber-400",
    bg: "bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/80 dark:border-amber-500/40 dark:text-amber-300",
  },
  reserved: {
    label: "REZERVISANO",
    dot: "bg-sky-500 dark:bg-sky-400",
    text: "text-sky-700 dark:text-sky-400",
    bg: "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/80 dark:border-sky-500/40 dark:text-sky-300",
  },
  returned: {
    label: "VRAĆENO",
    dot: "bg-teal-500 dark:bg-teal-400",
    text: "text-teal-700 dark:text-teal-400",
    bg: "bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/80 dark:border-teal-500/40 dark:text-teal-300",
  },
  written_off: {
    label: "RASHODOVANO",
    dot: "bg-slate-400",
    text: "text-slate-600 dark:text-slate-400",
    bg: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-900/80 dark:border-slate-700/40 dark:text-slate-300",
  },
};

const STATUS_CHIPS: Array<{ key: AssetStatus | "all"; label: string }> = [
  { key: "all", label: "Sve" },
  { key: "available", label: "Dostupno" },
  { key: "at_event", label: "Na događaju" },
  { key: "in_service", label: "Na servisu" },
  { key: "damaged", label: "Oštećeno" },
  { key: "in_transit", label: "U transportu" },
  { key: "reserved", label: "Rezervisano" },
  { key: "returned", label: "Vraćeno" },
];

function assetPhotoUrl(path: string) {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  const { data } = supabase.storage.from("asset-photos").getPublicUrl(path);
  return data.publicUrl;
}

type SortField =
  | "name"
  | "code"
  | "purchase_date"
  | "quantity"
  | "purchase_value"
  | "written_off_value"
  | "current_value"
  | "depreciation_rate"
  | "status";

function formatMoney2(value: number | null | undefined): string {
  if (value == null) return "—";
  return new Intl.NumberFormat("sr-RS", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatQty(value: number | null | undefined): string {
  if (value == null) return "1";
  const n = Number(value);
  if (!Number.isFinite(n)) return "1";
  return Number.isInteger(n)
    ? String(n)
    : new Intl.NumberFormat("sr-RS", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 3,
      }).format(n);
}

export default function AssetsList() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rjParam = searchParams.get("rj") || "all";

  const [q, setQ] = useState("");
  const [status, setStatus] = useState<AssetStatus | "all">("all");
  const [workUnit, setWorkUnit] = useState<string>(rjParam);
  const [viewMode, setViewMode] = useState<"grid" | "list">("list");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [wuDialogOpen, setWuDialogOpen] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState<{ ids: string[]; label: string } | null>(null);
  const [targetWorkUnitId, setTargetWorkUnitId] = useState<string>("");
  const [sortField, setSortField] = useState<SortField>("code");
  const [sortDesc, setSortDesc] = useState(false);

  // QR Print Dialog State
  const [qrPrintOpen, setQrPrintOpen] = useState(false);
  const [qrPrintItems, setQrPrintItems] = useState<QrItem[]>([]);
  const [qrDialogTitle, setQrDialogTitle] = useState<string>("");

  const qc = useQueryClient();
  const scanCart = useScanCart();
  const { hasPermission } = useAuth();
  const canManage = hasPermission("manage_assets");

  useEffect(() => {
    const rj = searchParams.get("rj") || "all";
    if (rj !== workUnit) {
      setWorkUnit(rj);
    }
  }, [searchParams, workUnit]);

  const handleWorkUnitChange = (val: string) => {
    setWorkUnit(val);
    const next = new URLSearchParams(searchParams);
    if (val === "all") next.delete("rj");
    else next.set("rj", val);
    setSearchParams(next);
  };

  const handleAddToCart = (a: { id: string; code: string; name: string; serial_number?: string | null }) => {
    const added = scanCart.add({ id: a.id, code: a.code, name: a.name, serial_number: a.serial_number });
    if (added) {
      toast.success(`„${a.name}” dodat u korpu za izdavanje`);
    } else {
      toast.info(`„${a.name}” je već u korpi`);
    }
  };

  const handleAddSelectedToCart = () => {
    const selectedAssets = (assets ?? []).filter((a) => selected.has(a.id));
    let count = 0;
    selectedAssets.forEach((a) => {
      if (scanCart.add({ id: a.id, code: a.code, name: a.name, serial_number: a.serial_number })) {
        count++;
      }
    });
    if (count > 0) {
      toast.success(`Dodato ${count} stavki u korpu za izdavanje`);
      clearSelection();
    } else {
      toast.info("Izabrane stavke se već nalaze u korpi");
    }
  };

  const { data: workUnits } = useQuery({
    queryKey: ["work-units"],
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("work_units")
        .select("id, code, name, description, sort_order")
        .order("sort_order", { ascending: true })
        .order("code", { ascending: true });
      if (error) throw error;
      return (data ?? []) as WorkUnitItem[];
    },
  });

  const { data: assets, isLoading } = useQuery({
    queryKey: ["assets", q, status, workUnit],
    queryFn: async () => {
      let query = supabase
        .from("assets")
        .select(
          "id,code,name,description,serial_number,status,purchase_date,purchase_value,written_off_value,current_value,depreciation_rate,quantity,unit,work_unit_id,work_units:work_unit_id(id,code,name,sort_order),asset_photos(storage_path,is_primary,created_at)",
        )
        .order("code", { ascending: true })
        .limit(2000);

      if (status !== "all") query = query.eq("status", status);
      if (workUnit === "__none") query = query.is("work_unit_id", null);
      else if (workUnit !== "all") query = query.eq("work_unit_id", workUnit);
      if (q.trim()) {
        const term = q.trim();
        query = query.or(
          `name.ilike.%${term}%,code.ilike.%${term}%,description.ilike.%${term}%,serial_number.ilike.%${term}%`,
        );
      }
      const { data, error } = await query;
      if (error) throw error;
      const rows = data ?? [];

      return rows.map((asset) => {
        const photos = (
          asset as unknown as {
            asset_photos?: Array<{ storage_path: string; is_primary: boolean; created_at: string }>;
          }
        ).asset_photos ?? [];
        const sortedPhotos = [...photos].sort((p1, p2) => {
          if (p1.is_primary !== p2.is_primary) return p1.is_primary ? -1 : 1;
          return (p2.created_at || "").localeCompare(p1.created_at || "");
        });
        return {
          ...asset,
          thumbnail_path: sortedPhotos[0]?.storage_path ?? null,
        };
      });
    },
  });

  const updateStatus = useMutation({
    mutationFn: async (newStatus: AssetStatus) => {
      const ids = Array.from(selected);
      const { error } = await supabase
        .from("assets")
        .update({ status: newStatus })
        .in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Status ažuriran za izabranu opremu");
      qc.invalidateQueries({ queryKey: ["assets"] });
      clearSelection();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const moveWorkUnit = useMutation({
    mutationFn: async (targetId: string) => {
      const ids = Array.from(selected);
      const { error } = await supabase
        .from("assets")
        .update({ work_unit_id: targetId || null })
        .in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`Uspešno premešteno ${selected.size} stavki u radnu jedinicu`);
      qc.invalidateQueries({ queryKey: ["assets"] });
      qc.invalidateQueries({ queryKey: ["work-units-asset-counts"] });
      setBulkMoveOpen(false);
      setTargetWorkUnitId("");
      clearSelection();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const deleteAssets = useMutation({
    mutationFn: async (ids: string[]) => {
      for (let i = 0; i < ids.length; i += 80) {
        const chunk = ids.slice(i, i + 80);
        const { error } = await supabase.from("assets").delete().in("id", chunk);
        if (error) throw error;
      }
      return ids.length;
    },
    onSuccess: (count) => {
      toast.success(
        count === 1
          ? "Komad opreme je trajno obrisan."
          : `Trajno je obrisano ${count} stavki opreme.`
      );
      setDeleteTargets(null);
      qc.invalidateQueries({ queryKey: ["assets"] });
      qc.invalidateQueries({ queryKey: ["work-units-asset-counts"] });
      clearSelection();
    },
    onError: (e) => toast.error(`Greška pri brisanju: ${(e as Error).message}`),
  });

  const allIds = useMemo(() => assets?.map((a) => a.id) ?? [], [assets]);
  const allChecked = allIds.length > 0 && allIds.every((id) => selected.has(id));
  const someChecked = selected.size > 0 && !allChecked;

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDesc(!sortDesc);
    } else {
      setSortField(field);
      setSortDesc(false);
    }
  };

  const sortedAssets = useMemo(() => {
    if (!assets) return [];
    return [...assets].sort((a, b) => {
      let valA: any = a[sortField as keyof typeof a];
      let valB: any = b[sortField as keyof typeof b];

      if (sortField === "status") {
        valA = ASSET_STATUS_LABEL[a.status] ?? a.status;
        valB = ASSET_STATUS_LABEL[b.status] ?? b.status;
      }

      if (valA == null) valA = "";
      if (valB == null) valB = "";

      if (typeof valA === "string" && typeof valB === "string") {
        return sortDesc ? valB.localeCompare(valA) : valA.localeCompare(valB);
      }
      if (typeof valA === "number" && typeof valB === "number") {
        return sortDesc ? valB - valA : valA - valB;
      }
      return 0;
    });
  }, [assets, sortField, sortDesc]);

  const groupedByWorkUnit = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        code: string;
        label: string;
        sortOrder: number;
        items: typeof sortedAssets;
        nabSum: number;
        otpSum: number;
        sadSum: number;
      }
    >();

    for (const a of sortedAssets) {
      const wu = (a as unknown as {
        work_units: { id: string; code: string; name: string; sort_order: number } | null;
      }).work_units;
      const key = wu ? wu.id : "__unassigned";
      let grp = groups.get(key);
      if (!grp) {
        grp = {
          key,
          code: wu ? wu.code : "999",
          label: wu ? `RJ: ${wu.code} ${wu.name}` : "NERASPOREĐENA OPREMA (BEZ RJ)",
          sortOrder: wu ? wu.sort_order : 999999,
          items: [],
          nabSum: 0,
          otpSum: 0,
          sadSum: 0,
        };
        groups.set(key, grp);
      }
      grp.items.push(a);
      grp.nabSum += Number(a.purchase_value ?? 0);
      grp.otpSum += Number(a.written_off_value ?? 0);
      grp.sadSum += Number(a.current_value ?? 0);
    }

    return Array.from(groups.values()).sort(
      (a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code)
    );
  }, [sortedAssets]);

  const grandTotals = useMemo(() => {
    return groupedByWorkUnit.reduce(
      (acc, g) => ({
        nab: acc.nab + g.nabSum,
        otp: acc.otp + g.otpSum,
        sad: acc.sad + g.sadSum,
      }),
      { nab: 0, otp: 0, sad: 0 }
    );
  }, [groupedByWorkUnit]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: assets?.length ?? 0 };
    (assets ?? []).forEach((a) => {
      counts[a.status] = (counts[a.status] ?? 0) + 1;
    });
    return counts;
  }, [assets]);

  const totalValue = useMemo(() => {
    return (sortedAssets ?? []).reduce((acc, a) => acc + (a.current_value ?? 0), 0);
  }, [sortedAssets]);

  const toggle = (id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleAll = () => {
    setSelected((s) => {
      if (allIds.every((id) => s.has(id))) return new Set();
      return new Set(allIds);
    });
  };
  const clearSelection = () => setSelected(new Set());

  const onPrintSelected = () => {
    const items = (assets ?? [])
      .filter((a) => selected.has(a.id))
      .map((a) => ({ code: a.code, name: a.name, serial: a.serial_number }));
    if (!items.length) {
      toast.error("Nema selektovanih stavki");
      return;
    }
    setQrPrintItems(items);
    setQrDialogTitle(`Štampa QR Nalepnica (${items.length} izabranih)`);
    setQrPrintOpen(true);
  };

  const onPrintAll = () => {
    const ordered = groupedByWorkUnit.flatMap((g) => g.items);
    if (!ordered.length) {
      toast.error("Nema opreme za štampu");
      return;
    }
    setQrPrintItems(
      ordered.map((a) => ({ code: a.code, name: a.name, serial: a.serial_number }))
    );
    setQrDialogTitle(`Štampa svih QR Nalepnica (${ordered.length} komada)`);
    setQrPrintOpen(true);
  };

  const onExportCsv = () => {
    if (!groupedByWorkUnit.length) {
      toast.error("Nema podataka za izvoz");
      return;
    }
    const flatRows = groupedByWorkUnit.flatMap((g) =>
      g.items.map((a, idx) => ({
        rbr: idx + 1,
        wuCode: g.code === "999" ? "" : g.code,
        wuLabel: g.label,
        asset: a,
      }))
    );
    exportCsv(`inventar-${new Date().toISOString().slice(0, 10)}`, flatRows, [
      { header: "Rbr", value: (r) => r.rbr },
      { header: "Šifra RJ", value: (r) => r.wuCode },
      { header: "Radna jedinica", value: (r) => r.wuLabel },
      { header: "Šifra", value: (r) => r.asset.code },
      { header: "Naziv", value: (r) => r.asset.name },
      { header: "Opis", value: (r) => r.asset.description ?? "" },
      { header: "JM", value: (r) => r.asset.unit ?? "KOM" },
      { header: "Dat.aktiv.", value: (r) => r.asset.purchase_date ?? "" },
      { header: "Količina", value: (r) => r.asset.quantity ?? 1 },
      { header: "Nab. vredn.", value: (r) => r.asset.purchase_value != null ? Number(r.asset.purchase_value).toFixed(2) : "" },
      { header: "Otp. vredn.", value: (r) => r.asset.written_off_value != null ? Number(r.asset.written_off_value).toFixed(2) : "" },
      { header: "Sadašnja vredn.", value: (r) => r.asset.current_value != null ? Number(r.asset.current_value).toFixed(2) : "" },
      { header: "Stopa amort. (%)", value: (r) => r.asset.depreciation_rate ?? "" },
      { header: "Status", value: (r) => r.asset.status },
    ]);
    toast.success(`Izvezeno ${flatRows.length} stavki`);
  };

  return (
    <PageContainer>
      <PageHeader
        title="Oprema"
        description="Sva osnovna sredstva i event oprema"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={onPrintAll}
              disabled={!sortedAssets.length}
              className="gap-1.5 h-9.5 text-sm border-cyan-500/40 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10"
            >
              <Printer className="h-4 w-4" />
              <span>Štampaj sve QR ({sortedAssets.length})</span>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="gap-1.5 h-9.5 text-sm">
                  <MoreHorizontal className="h-4 w-4 text-muted-foreground" />
                  <span className="hidden sm:inline">Alati i Izvoz</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={() => setWuDialogOpen(true)} className="cursor-pointer">
                  <Building2 className="mr-2 h-4 w-4 text-amber-500" /> Nova radna jedinica (RJ)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onPrintAll} className="cursor-pointer">
                  <Printer className="mr-2 h-4 w-4 text-cyan-500" /> Štampaj sve QR
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setImportOpen(true)} className="cursor-pointer">
                  <Upload className="mr-2 h-4 w-4 text-blue-500" /> Uvoz CSV/XML
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onExportCsv} className="cursor-pointer">
                  <FileDown className="mr-2 h-4 w-4 text-emerald-500" /> Izvoz CSV
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button asChild className="gap-1.5 h-9.5 text-sm shadow-sm">
              <Link to="/assets/new">
                <Plus className="h-4 w-4" /> <span>Nova oprema</span>
              </Link>
            </Button>
          </div>
        }
      />

      {/* Top Filter & Toolbar Bar (Mobile-First responsive grid) */}
      <div className="space-y-2.5 mb-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              placeholder="Pretraži po nazivu, šifri, opisu ili serijskom broju…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-10 pr-20 bg-slate-900/60 border-slate-800 focus-visible:ring-primary/50 text-sm h-10 rounded-lg"
            />
            <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
              {q && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                  onClick={() => setQ("")}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-primary hover:bg-primary/10"
                onClick={() => setCameraOpen(true)}
                title="Skeniraj barkod ili QR kod opreme kamerom"
              >
                <Camera className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap lg:flex-nowrap items-center gap-2">
            <div className="col-span-2 sm:w-auto flex items-center gap-1.5">
              <Select value={workUnit} onValueChange={handleWorkUnitChange}>
                <SelectTrigger className="w-full sm:w-48 bg-slate-900/60 border-slate-800 h-10 rounded-lg text-sm">
                  <div className="flex items-center gap-1.5 truncate">
                    <Building2 className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <SelectValue placeholder="Sve Radne Jedinice" />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Sve Radne Jedinice (RJ)</SelectItem>
                  {workUnits?.map((wu) => (
                    <SelectItem key={wu.id} value={wu.id}>
                      {formatWorkUnitLabel(wu)}
                    </SelectItem>
                  ))}
                  <SelectItem value="__none">Bez radne jedinice</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-10 w-10 shrink-0 bg-slate-900/60 border-slate-800"
                onClick={() => setWuDialogOpen(true)}
                title="Dodaj novu radnu jedinicu (RJ)"
              >
                <Plus className="h-4 w-4 text-amber-400" />
              </Button>
            </div>

            <Select
              value={status}
              onValueChange={(v) => setStatus(v as AssetStatus | "all")}
            >
              <SelectTrigger className="w-full sm:w-36 bg-slate-900/60 border-slate-800 h-10 rounded-lg text-sm">
                <SelectValue placeholder="Svi Statusi" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Svi Statusi</SelectItem>
                {STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {ASSET_STATUS_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* View Mode Toggle Switcher */}
            <div className="flex items-center justify-end bg-slate-900/80 border border-slate-800 rounded-lg p-1 h-10 gap-1 justify-self-end sm:ml-auto lg:ml-0">
              <Button
                variant={viewMode === "grid" ? "secondary" : "ghost"}
                size="icon"
                className={`h-8 w-8 rounded-md transition ${
                  viewMode === "grid"
                    ? "bg-slate-800 text-white shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => setViewMode("grid")}
                title="Prikaz u mreži (Grid)"
              >
                <LayoutGrid className="h-4 w-4" />
              </Button>
              <Button
                variant={viewMode === "list" ? "secondary" : "ghost"}
                size="icon"
                className={`h-8 w-8 rounded-md transition ${
                  viewMode === "list"
                    ? "bg-slate-800 text-white shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => setViewMode("list")}
                title="Prikaz u listi (Tabela)"
              >
                <ListIcon className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Horizontal Touch-Friendly Quick Status Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-2 scrollbar-none">
        {STATUS_CHIPS.map((chip) => {
          const isActive = status === chip.key;
          const count = statusCounts[chip.key] ?? 0;
          return (
            <button
              key={chip.key}
              type="button"
              onClick={() => setStatus(chip.key)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-all duration-200 border cursor-pointer ${
                isActive
                  ? "bg-primary text-primary-foreground border-primary shadow-sm"
                  : "bg-slate-900/60 hover:bg-slate-800/80 text-muted-foreground hover:text-foreground border-slate-800"
              }`}
            >
              <span>{chip.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-semibold ${
                  isActive
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-slate-800 text-muted-foreground"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* KPI & Summary Bar */}
      <div className="flex items-center justify-between text-xs text-muted-foreground px-1 pb-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span>
            Prikazano: <strong className="text-foreground font-semibold">{sortedAssets.length}</strong> od <span className="font-mono">{assets?.length ?? 0}</span> artikala
          </span>
          <span className="hidden sm:inline text-slate-700">•</span>
          <span className="hidden sm:inline">
            Ukupna vrednost: <strong className="text-foreground font-mono font-semibold">{formatRSD(totalValue)}</strong>
          </span>
        </div>
        {selected.size > 0 && (
          <Badge variant="outline" className="bg-primary/10 border-primary/30 text-primary text-[11px] font-semibold">
            {selected.size} izabrano
          </Badge>
        )}
      </div>

      {/* Selected Action Bar */}
      {selected.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 p-2.5 px-4 text-sm shadow-sm backdrop-blur-md">
          <span className="font-semibold text-primary">{selected.size} izabrano</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleAddSelectedToCart}
              className="h-8.5 text-xs rounded-lg border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20"
            >
              <ShoppingCart className="mr-1.5 h-3.5 w-3.5" /> U korpu ({selected.size})
            </Button>

            <Select onValueChange={(val) => updateStatus.mutate(val as AssetStatus)}>
              <SelectTrigger className="h-8.5 w-36 bg-background text-xs rounded-lg">
                <SelectValue placeholder="Promeni status" />
              </SelectTrigger>
              <SelectContent>
                {STATUSES.map((s) => (
                  <SelectItem key={s} value={s} className="text-xs">
                    {ASSET_STATUS_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              size="sm"
              variant="outline"
              onClick={() => setBulkMoveOpen(true)}
              className="h-8.5 text-xs rounded-lg border-blue-500/40 text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20"
            >
              <Building2 className="mr-1.5 h-3.5 w-3.5" /> Premesti u RJ
            </Button>

            <Button
              size="sm"
              variant="outline"
              onClick={onPrintSelected}
              className="h-8.5 text-xs rounded-lg border-cyan-500/40 text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 hover:bg-cyan-500/20"
            >
              <Printer className="mr-1.5 h-3.5 w-3.5" /> QR nalepnice
            </Button>
            {canManage && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setDeleteTargets({
                    ids: Array.from(selected),
                    label: `${selected.size} izabranih komada opreme`,
                  })
                }
                className="h-8.5 text-xs rounded-lg border-rose-500/40 text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/20"
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Obriši ({selected.size})
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={clearSelection}
              className="h-8.5 text-xs px-2.5 rounded-lg"
            >
              <X className="mr-1 h-3.5 w-3.5" /> Poništi
            </Button>
          </div>
        </div>
      )}

      {/* Content Area */}
      {isLoading ? (
        <div className="p-16 text-center text-muted-foreground">Učitavanje opreme…</div>
      ) : !sortedAssets.length ? (
        <Card className="p-12 text-center card-elevated">
          <Package className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
          <h3 className="font-medium text-lg">Nema opreme</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Nismo pronašli stavke za izabrane filtere.
          </p>
          <Button asChild className="mt-4">
            <Link to="/assets/new">
              <Plus className="mr-2 h-4 w-4" />
              Nova oprema
            </Link>
          </Button>
        </Card>
      ) : viewMode === "grid" ? (
        /* GRID VIEW (Desktop card layout matching mockup) */
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4.5">
          {sortedAssets.map((a) => {
            const isSel = selected.has(a.id);
            const statusCfg = STATUS_CONFIG[a.status] ?? STATUS_CONFIG.available;
            const wuObj = (a as unknown as { work_units?: { code: string; name: string } | null }).work_units;
            const wuBadgeLabel = wuObj ? formatWorkUnitLabel(wuObj) : "Oprema";

            return (
              <Link
                key={a.id}
                to={`/assets/${a.id}`}
                className={`group relative flex flex-col justify-between rounded-2xl overflow-hidden border bg-slate-900/70 hover:bg-slate-900/90 transition-all duration-300 hover:border-slate-700 hover:shadow-xl cursor-pointer ${
                  isSel
                    ? "border-primary ring-2 ring-primary/40 bg-primary/5"
                    : "border-slate-800/80"
                }`}
              >
                {/* Photo & Overlays */}
                <div className="relative aspect-16/10 w-full overflow-hidden bg-slate-950">
                  {a.thumbnail_path ? (
                    <img
                      src={assetPhotoUrl(a.thumbnail_path)}
                      alt={a.name}
                      className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500 ease-out"
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src =
                          "https://images.unsplash.com/photo-1581092160607-ee22621dd758?w=500&auto=format&fit=crop&q=80";
                      }}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-slate-700 bg-slate-950">
                      <Package className="h-10 w-10 stroke-1" />
                    </div>
                  )}

                  {/* Top-left Code Badge */}
                  <div className="absolute top-3 left-3 bg-black/75 backdrop-blur-md px-2 py-0.5 rounded-md text-[11px] font-mono tracking-wider text-slate-200 uppercase font-semibold border border-white/10 shadow-sm">
                    {a.code || "BEZ ŠIFRE"}
                  </div>

                  {/* Top-right Status Badge */}
                  <div
                    className={`absolute top-3 right-3 backdrop-blur-md px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 border shadow-sm ${statusCfg.bg}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${statusCfg.dot}`} />
                    <span>{statusCfg.label}</span>
                  </div>

                  {/* Multi-select check icon overlay with ergonomic touch area */}
                  <button
                    type="button"
                    aria-label={`Izaberi ${a.name}`}
                    className="absolute bottom-2.5 left-2.5 h-9 w-9 rounded-lg bg-black/60 backdrop-blur-xs flex items-center justify-center hover:bg-black/80 transition cursor-pointer z-10"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      toggle(a.id);
                    }}
                  >
                    <div
                      className={`h-5 w-5 rounded-md border flex items-center justify-center transition ${
                        isSel
                          ? "bg-primary border-primary text-primary-foreground"
                          : "border-white/50 bg-black/40 hover:border-white"
                      }`}
                    >
                      {isSel && <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={3} />}
                    </div>
                  </button>
                </div>

                {/* Card Info Content */}
                <div className="p-4 flex flex-col flex-1 justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-[11px] font-semibold text-primary/80 uppercase tracking-wider truncate">
                        {wuBadgeLabel}
                      </span>
                      {/* 3-Dots Quick Actions Menu */}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground hover:bg-slate-800/80 rounded-md -mr-1 transition cursor-pointer"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleAddToCart(a);
                            }}
                            className="cursor-pointer"
                          >
                            <ShoppingCart className="mr-2 h-4 w-4 text-emerald-500" /> Dodaj u korpu
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setQrPrintItems([{ code: a.code, name: a.name, serial: a.serial_number }]);
                              setQrDialogTitle(`Štampa QR Nalepnice (${a.code})`);
                              setQrPrintOpen(true);
                            }}
                            className="cursor-pointer"
                          >
                            <Printer className="mr-2 h-4 w-4 text-cyan-500" /> Štampaj QR nalepnicu
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              navigator.clipboard.writeText(a.code);
                              toast.success(`Kopirana šifra: ${a.code}`);
                            }}
                            className="cursor-pointer"
                          >
                            <Copy className="mr-2 h-4 w-4 text-slate-400" /> Kopiraj šifru
                          </DropdownMenuItem>
                          {canManage && (
                            <DropdownMenuItem
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setDeleteTargets({
                                  ids: [a.id],
                                  label: `${a.code} — ${a.name}`,
                                });
                              }}
                              className="cursor-pointer text-rose-600 dark:text-rose-400 focus:text-rose-600 focus:bg-rose-500/10"
                            >
                              <Trash2 className="mr-2 h-4 w-4" /> Obriši opremu
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    <h3 className="font-bold text-slate-100 text-base tracking-tight line-clamp-1 group-hover:text-primary transition-colors">
                      {a.name}
                    </h3>
                    {a.description ? (
                      <p className="text-xs text-slate-400 line-clamp-1 mt-1 leading-relaxed">
                        {a.description}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-2 pt-2 text-xs border-t border-slate-800/80">
                    <div className="flex justify-between items-center text-slate-400">
                      <span>Serijski Br:</span>
                      <span className="font-mono text-slate-200 font-medium">
                        {a.serial_number || "—"}
                      </span>
                    </div>
                  </div>

                  {/* Card Footer: Value */}
                  <div className="pt-2.5 border-t border-slate-800/80 flex justify-between items-center text-xs">
                    <span className="text-slate-400">Trenutna vrednost:</span>
                    <span className="font-bold text-sm font-mono text-slate-100">
                      {formatRSD(a.current_value ?? null)}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        /* LIST VIEW — Zero-Scroll Desktop PDF Table + Mobile-First Cards */
        <div className="space-y-4">
          {/* Desktop PDF-Style Fixed-Width Table (no horizontal slider) */}
          <Card className="hidden lg:block overflow-hidden card-elevated">
            <table className="w-full table-fixed text-[11px] border-collapse">
              <thead>
                <tr className="bg-muted/60 border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th className="py-2 px-1.5 w-7 text-center">
                    <Checkbox
                      checked={allChecked ? true : someChecked ? "indeterminate" : false}
                      onCheckedChange={toggleAll}
                      aria-label="Izaberi sve"
                    />
                  </th>
                  <th className="py-2 px-1 text-right w-8">Rbr</th>
                  <th
                    className="py-2 px-1.5 w-22 text-left cursor-pointer select-none hover:text-foreground whitespace-nowrap"
                    onClick={() => handleSort("code")}
                  >
                    <span className="inline-flex items-center gap-0.5">
                      Šifra
                      {sortField === "code" &&
                        (sortDesc ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />)}
                    </span>
                  </th>
                  <th
                    className="py-2 px-1.5 text-left cursor-pointer select-none hover:text-foreground"
                    onClick={() => handleSort("name")}
                  >
                    <span className="inline-flex items-center gap-0.5">
                      Naziv
                      {sortField === "name" &&
                        (sortDesc ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />)}
                    </span>
                  </th>
                  <th className="hidden xl:table-cell py-2 px-1.5 w-[13%] text-left">Opis</th>
                  <th className="py-2 px-1 w-10 text-center">JM</th>
                  <th
                    className="hidden xl:table-cell py-2 px-1 w-18 text-center cursor-pointer select-none hover:text-foreground whitespace-nowrap"
                    onClick={() => handleSort("purchase_date")}
                  >
                    <span className="inline-flex items-center gap-0.5">
                      Dat.aktiv.
                      {sortField === "purchase_date" &&
                        (sortDesc ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />)}
                    </span>
                  </th>
                  <th
                    className="py-2 px-1 w-11 text-right cursor-pointer select-none hover:text-foreground whitespace-nowrap"
                    onClick={() => handleSort("quantity")}
                  >
                    <span className="inline-flex items-center justify-end gap-0.5">
                      Kol.
                      {sortField === "quantity" &&
                        (sortDesc ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />)}
                    </span>
                  </th>
                  <th
                    className="py-2 px-1.5 w-21 text-right cursor-pointer select-none hover:text-foreground whitespace-nowrap"
                    onClick={() => handleSort("purchase_value")}
                  >
                    <span className="inline-flex items-center justify-end gap-0.5">
                      Nab. vr.
                      {sortField === "purchase_value" &&
                        (sortDesc ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />)}
                    </span>
                  </th>
                  <th
                    className="py-2 px-1.5 w-20 text-right cursor-pointer select-none hover:text-foreground whitespace-nowrap"
                    onClick={() => handleSort("written_off_value")}
                  >
                    <span className="inline-flex items-center justify-end gap-0.5">
                      Otp. vr.
                      {sortField === "written_off_value" &&
                        (sortDesc ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />)}
                    </span>
                  </th>
                  <th
                    className="py-2 px-1.5 w-21 text-right cursor-pointer select-none hover:text-foreground whitespace-nowrap"
                    onClick={() => handleSort("current_value")}
                  >
                    <span className="inline-flex items-center justify-end gap-0.5">
                      Sad. vr.
                      {sortField === "current_value" &&
                        (sortDesc ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />)}
                    </span>
                  </th>
                  <th
                    className="hidden xl:table-cell py-2 px-1 w-11 text-right cursor-pointer select-none hover:text-foreground whitespace-nowrap"
                    onClick={() => handleSort("depreciation_rate")}
                  >
                    <span className="inline-flex items-center justify-end gap-0.5">
                      Am.%
                      {sortField === "depreciation_rate" &&
                        (sortDesc ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />)}
                    </span>
                  </th>
                  <th
                    className="py-2 px-1 w-20 text-center cursor-pointer select-none hover:text-foreground"
                    onClick={() => handleSort("status")}
                  >
                    Status
                  </th>
                  <th className="py-2 px-1 w-8 text-right">Akc.</th>
                </tr>
              </thead>
              <tbody>
                {groupedByWorkUnit.map((group) => (
                  <Fragment key={group.key}>
                    {/* RJ Section Header Row */}
                    <tr className="bg-amber-500/10 dark:bg-amber-950/30 border-y border-amber-500/30">
                      <td colSpan={14} className="px-3 py-2 font-bold text-xs tracking-wide text-amber-800 dark:text-amber-300">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2">
                            <Building2 className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                            <span>{group.label}</span>
                          </span>
                          <Badge variant="outline" className="text-[10px] font-mono border-amber-500/40 text-amber-700 dark:text-amber-300">
                            {group.items.length} stavki
                          </Badge>
                        </div>
                      </td>
                    </tr>

                    {/* Rows inside this RJ */}
                    {group.items.map((a, idx) => {
                      const isSel = selected.has(a.id);
                      return (
                        <tr
                          key={a.id}
                          onClick={() => navigate(`/assets/${a.id}`)}
                          className={`border-b border-border/50 cursor-pointer hover:bg-accent/40 transition-colors ${
                            isSel ? "bg-primary/10" : ""
                          }`}
                        >
                          <td
                            className="py-1.5 px-1.5 text-center cursor-pointer"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggle(a.id);
                            }}
                          >
                            <Checkbox
                              checked={isSel}
                              onClick={(e) => e.stopPropagation()}
                              onCheckedChange={() => toggle(a.id)}
                              aria-label={`Izaberi ${a.name}`}
                            />
                          </td>
                          <td className="py-1.5 px-1 text-right font-mono text-muted-foreground tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-1.5 px-1.5 font-mono font-semibold text-cyan-600 dark:text-cyan-400 truncate" title={a.code}>
                            {a.code}
                          </td>
                          <td className="py-1.5 px-1.5 font-medium text-foreground min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {a.thumbnail_path && (
                                <img
                                  src={assetPhotoUrl(a.thumbnail_path)}
                                  alt={a.name}
                                  className="h-6 w-6 rounded object-contain border border-border bg-muted shrink-0"
                                  loading="lazy"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-semibold" title={a.name}>
                                  {a.name}
                                </div>
                                {(a.description || a.purchase_date) && (
                                  <div className="xl:hidden text-[10px] text-muted-foreground truncate">
                                    {[a.description, formatDate(a.purchase_date)].filter((v) => v && v !== "—").join(" · ")}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="hidden xl:table-cell py-1.5 px-1.5 text-muted-foreground truncate" title={a.description || ""}>
                            {a.description || "—"}
                          </td>
                          <td className="py-1.5 px-1 text-center font-mono uppercase truncate">
                            {a.unit || "KOM"}
                          </td>
                          <td className="hidden xl:table-cell py-1.5 px-1 text-center font-mono whitespace-nowrap text-muted-foreground">
                            {formatDate(a.purchase_date)}
                          </td>
                          <td className="py-1.5 px-1 text-right font-mono tabular-nums truncate">
                            {formatQty(a.quantity)}
                          </td>
                          <td className="py-1.5 px-1.5 text-right font-mono tabular-nums truncate" title={formatMoney2(a.purchase_value)}>
                            {formatMoney2(a.purchase_value)}
                          </td>
                          <td className="py-1.5 px-1.5 text-right font-mono tabular-nums truncate text-muted-foreground" title={formatMoney2(a.written_off_value)}>
                            {formatMoney2(a.written_off_value)}
                          </td>
                          <td className="py-1.5 px-1.5 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400 truncate" title={formatMoney2(a.current_value)}>
                            {formatMoney2(a.current_value)}
                          </td>
                          <td className="hidden xl:table-cell py-1.5 px-1 text-right font-mono tabular-nums text-muted-foreground">
                            {a.depreciation_rate != null ? `${a.depreciation_rate}%` : "—"}
                          </td>
                          <td className="py-1.5 px-1 text-center">
                            <AssetStatusBadge status={a.status} className="text-[9.5px] px-1.5 py-0.5 max-w-full truncate" />
                          </td>
                          <td
                            className="py-1.5 px-1 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 text-muted-foreground hover:text-foreground cursor-pointer"
                                >
                                  <MoreHorizontal className="h-3.5 w-3.5" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48">
                                <DropdownMenuItem
                                  onClick={() => handleAddToCart(a)}
                                  className="cursor-pointer"
                                >
                                  <ShoppingCart className="mr-2 h-4 w-4 text-emerald-500" /> Dodaj u korpu
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => {
                                    setQrPrintItems([{ code: a.code, name: a.name, serial: a.serial_number }]);
                                    setQrDialogTitle(`Štampa QR Nalepnice (${a.code})`);
                                    setQrPrintOpen(true);
                                  }}
                                  className="cursor-pointer"
                                >
                                  <Printer className="mr-2 h-4 w-4 text-cyan-500" /> Štampaj QR
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => {
                                    navigator.clipboard.writeText(a.code);
                                    toast.success(`Kopirana šifra: ${a.code}`);
                                  }}
                                  className="cursor-pointer"
                                >
                                  <Copy className="mr-2 h-4 w-4 text-slate-400" /> Kopiraj šifru
                                </DropdownMenuItem>
                                {canManage && (
                                  <DropdownMenuItem
                                    onClick={() =>
                                      setDeleteTargets({
                                        ids: [a.id],
                                        label: `${a.code} — ${a.name}`,
                                      })
                                    }
                                    className="cursor-pointer text-rose-600 dark:text-rose-400 focus:text-rose-600 focus:bg-rose-500/10"
                                  >
                                    <Trash2 className="mr-2 h-4 w-4" /> Obriši opremu
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      );
                    })}

                    {/* RJ Subtotal Row */}
                    <tr className="bg-muted/50 border-b-2 border-border font-bold text-[11px]">
                      <td colSpan={4} className="py-2 px-2 text-right text-foreground">
                        Ukupno za {group.label}:
                      </td>
                      <td className="hidden xl:table-cell" />
                      <td />
                      <td className="hidden xl:table-cell" />
                      <td />
                      <td className="py-2 px-1.5 text-right font-mono tabular-nums truncate">
                        {formatMoney2(group.nabSum)}
                      </td>
                      <td className="py-2 px-1.5 text-right font-mono tabular-nums truncate">
                        {formatMoney2(group.otpSum)}
                      </td>
                      <td className="py-2 px-1.5 text-right font-mono tabular-nums truncate text-emerald-600 dark:text-emerald-400">
                        {formatMoney2(group.sadSum)}
                      </td>
                      <td className="hidden xl:table-cell" />
                      <td colSpan={2} />
                    </tr>
                  </Fragment>
                ))}

                {/* Grand Total Footer Row */}
                {groupedByWorkUnit.length > 1 && (
                  <tr className="bg-slate-900/80 text-white font-extrabold text-[11px] border-t-2 border-primary">
                    <td colSpan={4} className="py-2.5 px-2 text-right tracking-wider">
                      U K U P N O ({sortedAssets.length} stavki):
                    </td>
                    <td className="hidden xl:table-cell" />
                    <td />
                    <td className="hidden xl:table-cell" />
                    <td />
                    <td className="py-2.5 px-1.5 text-right font-mono tabular-nums truncate">
                      {formatMoney2(grandTotals.nab)}
                    </td>
                    <td className="py-2.5 px-1.5 text-right font-mono tabular-nums truncate">
                      {formatMoney2(grandTotals.otp)}
                    </td>
                    <td className="py-2.5 px-1.5 text-right font-mono tabular-nums truncate text-emerald-400">
                      {formatMoney2(grandTotals.sad)}
                    </td>
                    <td className="hidden xl:table-cell" />
                    <td colSpan={2} />
                  </tr>
                )}
              </tbody>
            </table>
          </Card>

          {/* Mobile-First & Tablet Grouped Card List (< lg) */}
          <div className="lg:hidden space-y-4">
            {groupedByWorkUnit.map((group) => (
              <Card key={group.key} className="overflow-hidden card-elevated">
                <div className="px-3.5 py-2.5 bg-amber-500/10 border-b border-amber-500/30 flex items-center justify-between gap-2">
                  <span className="font-bold text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5 truncate">
                    <Building2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{group.label}</span>
                  </span>
                  <Badge variant="outline" className="text-[10px] font-mono shrink-0">
                    {group.items.length} stavki
                  </Badge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-2.5 md:p-2.5">
                  {group.items.map((a, idx) => {
                    const isSel = selected.has(a.id);
                    return (
                      <div
                        key={a.id}
                        onClick={() => navigate(`/assets/${a.id}`)}
                        className={`flex items-start gap-2.5 p-3 md:rounded-xl md:border md:border-border/70 cursor-pointer transition ${
                          isSel ? "bg-primary/10 md:border-primary/40" : "hover:bg-accent/40"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle(a.id);
                          }}
                          className="pt-0.5 shrink-0 h-9 w-9 flex items-center justify-center rounded-lg hover:bg-muted/60"
                          aria-label={`Izaberi ${a.name}`}
                        >
                          <div
                            className={`h-5 w-5 rounded border-2 grid place-items-center ${
                              isSel ? "bg-primary border-primary text-primary-foreground" : "border-border"
                            }`}
                          >
                            {isSel && <CheckCircle2 className="h-3.5 w-3.5" />}
                          </div>
                        </button>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-cyan-500 truncate">
                              #{idx + 1} · {a.code}
                            </span>
                            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                              <AssetStatusBadge status={a.status} className="text-[10px]" />
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground">
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-48">
                                  <DropdownMenuItem onClick={() => handleAddToCart(a)} className="cursor-pointer">
                                    <ShoppingCart className="mr-2 h-4 w-4 text-emerald-500" /> Dodaj u korpu
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setQrPrintItems([{ code: a.code, name: a.name, serial: a.serial_number }]);
                                      setQrDialogTitle(`Štampa QR Nalepnice (${a.code})`);
                                      setQrPrintOpen(true);
                                    }}
                                    className="cursor-pointer"
                                  >
                                    <Printer className="mr-2 h-4 w-4 text-cyan-500" /> Štampaj QR
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => {
                                      navigator.clipboard.writeText(a.code);
                                      toast.success(`Kopirana šifra: ${a.code}`);
                                    }}
                                    className="cursor-pointer"
                                  >
                                    <Copy className="mr-2 h-4 w-4 text-slate-400" /> Kopiraj šifru
                                  </DropdownMenuItem>
                                  {canManage && (
                                    <DropdownMenuItem
                                      onClick={() =>
                                        setDeleteTargets({
                                          ids: [a.id],
                                          label: `${a.code} — ${a.name}`,
                                        })
                                      }
                                      className="cursor-pointer text-rose-600 dark:text-rose-400 focus:text-rose-600 focus:bg-rose-500/10"
                                    >
                                      <Trash2 className="mr-2 h-4 w-4" /> Obriši opremu
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </div>

                          <div className="font-semibold text-sm leading-snug">{a.name}</div>
                          {a.description && (
                            <div className="text-xs text-muted-foreground line-clamp-1">{a.description}</div>
                          )}

                          <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-[11px] font-mono text-muted-foreground bg-muted/30 rounded-lg p-2">
                            <span>JM: <strong className="text-foreground">{a.unit || "KOM"}</strong> · Kol: <strong className="text-foreground">{formatQty(a.quantity)}</strong></span>
                            <span className="text-right">Dat: {formatDate(a.purchase_date)}</span>
                            <span>Nab: {formatMoney2(a.purchase_value)}</span>
                            <span className="text-right">Otp: {formatMoney2(a.written_off_value)}</span>
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                              Sad: {formatMoney2(a.current_value)}
                            </span>
                            <span className="text-right">
                              Amort: {a.depreciation_rate != null ? `${a.depreciation_rate}%` : "—"}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="px-3.5 py-2.5 bg-muted/50 border-t text-[11px] font-mono space-y-1 font-bold">
                  <div className="text-foreground">Ukupno {group.label}</div>
                  <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 text-muted-foreground">
                    <span>Nab: {formatMoney2(group.nabSum)}</span>
                    <span>Otp: {formatMoney2(group.otpSum)}</span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      Sad: {formatMoney2(group.sadSum)} RSD
                    </span>
                  </div>
                </div>
              </Card>
            ))}

            {groupedByWorkUnit.length > 1 && (
              <Card className="p-3.5 bg-slate-900 text-white border-primary/50 text-xs font-mono space-y-1">
                <div className="font-extrabold tracking-wider">U K U P N O ({sortedAssets.length} stavki)</div>
                <div className="flex flex-wrap justify-between gap-2 text-[11px]">
                  <span>Nab: {formatMoney2(grandTotals.nab)}</span>
                  <span>Otp: {formatMoney2(grandTotals.otp)}</span>
                  <span className="text-emerald-400 font-bold">Sad: {formatMoney2(grandTotals.sad)} RSD</span>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      <ImportAssetsDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => qc.invalidateQueries({ queryKey: ["assets"] })}
      />

      <WorkUnitDialog
        open={wuDialogOpen}
        onOpenChange={setWuDialogOpen}
      />

      <AlertDialog open={!!deleteTargets} onOpenChange={(v) => !v && setDeleteTargets(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 className="h-5 w-5" /> Potvrda trajnog brisanja opreme
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>Da li ste sigurni da želite trajno da obrišete:</p>
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 font-semibold text-foreground">
                  {deleteTargets?.label}
                </div>
                <p className="text-xs font-medium text-destructive">
                  Pažnja: Ova akcija je nepovratna i trajno uklanja izabranu opremu zajedno sa njenim fotografijama, istorijom statusa, servisima i reversima.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteAssets.isPending}>Otkaži</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (deleteTargets?.ids.length) {
                  deleteAssets.mutate(deleteTargets.ids);
                }
              }}
              disabled={deleteAssets.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteAssets.isPending ? "Brisanje..." : "Potvrdi trajno brisanje"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <PrintQrDialog
        open={qrPrintOpen}
        onOpenChange={setQrPrintOpen}
        items={qrPrintItems}
        title={qrDialogTitle}
      />

      {/* Dijalog za pretragu skeniranjem kamerom */}
      <Dialog open={cameraOpen} onOpenChange={setCameraOpen}>
        <DialogContent className="max-w-md p-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Camera className="h-5 w-5 text-primary" /> Skeniranje koda opreme
            </DialogTitle>
          </DialogHeader>
          <div className="rounded-xl overflow-hidden mt-2 bg-black min-h-75 flex items-center justify-center">
            {cameraOpen && (
              <CameraScanner
                onScan={(res) => {
                  const code = typeof res === "string" ? res : res.code;
                  setQ(code);
                  setCameraOpen(false);
                  toast.success(`Očitan kod: ${code}`);
                }}
              />
            )}
          </div>
          <DialogFooter className="mt-2">
            <Button variant="outline" onClick={() => setCameraOpen(false)}>
              Zatvori
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dijalog za masovno premeštanje u Radnu jedinicu */}
      <Dialog open={bulkMoveOpen} onOpenChange={setBulkMoveOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-amber-500" /> Premesti selektovanu opremu u RJ
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">
              Izaberite ciljnu radnu jedinicu (RJ) za <strong>{selected.size}</strong> selektovanih artikala:
            </p>
            <div className="space-y-1.5">
              <Label>Radna jedinica (RJ)</Label>
              <Select value={targetWorkUnitId} onValueChange={setTargetWorkUnitId}>
                <SelectTrigger>
                  <SelectValue placeholder="Izaberite radnu jedinicu..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">— Bez radne jedinice —</SelectItem>
                  {workUnits?.map((wu) => (
                    <SelectItem key={wu.id} value={wu.id}>
                      {formatWorkUnitLabel(wu)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setBulkMoveOpen(false)}>
              Odustani
            </Button>
            <Button
              onClick={() => moveWorkUnit.mutate(targetWorkUnitId === "__none" ? "" : targetWorkUnitId)}
              disabled={moveWorkUnit.isPending || !targetWorkUnitId}
            >
              {moveWorkUnit.isPending ? "Premeštanje u toku..." : "Potvrdi premeštanje"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
