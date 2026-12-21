import { Fragment, useState, useMemo, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Printer, FileText, FileDown, Users, Building2 } from "lucide-react";
import { formatDateTime, formatQty, formatRSD } from "@/lib/format";
import { exportCsv } from "@/lib/csv";
import { getAuditLineResolution } from "@/lib/status";
import { formatWorkUnitLabel } from "@/components/assets/WorkUnitDialog";
import { useCompanySettings } from "@/features/company/use-company-settings";
import { toast } from "sonner";

export interface InventoryReportLine {
  id: string;
  expected_qty: number;
  counted_qty: number | null;
  note?: string | null;
  scanned_at?: string | null;
  scanned_by?: string | null;
  assets?: {
    id: string;
    code: string;
    name: string;
    serial_number?: string | null;
    unit?: string | null;
    status?: string | null;
    quantity?: number | null;
    purchase_value?: number | null;
    written_off_value?: number | null;
    current_value?: number | null;
    work_unit_id?: string | null;
    work_units?: { id?: string; code: string; name: string } | null;
  } | null;
}

export interface InventoryReportProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inventory: {
    id: string;
    name: string;
    type: "regular" | "ad_hoc";
    status: "open" | "completed" | "cancelled";
    started_at: string;
    completed_at?: string | null;
    notes?: string | null;
    work_units?: { code: string; name: string } | null;
  };
  lines: InventoryReportLine[];
}

type ReportMode = "summary" | "diffs" | "all";

interface AuditReportMeta {
  reportNumber: string;
  place: string;
  chairperson: string;
  member1: string;
  responsiblePerson: string;
  conclusion: string;
}

function getLineVerificationMethod(line: InventoryReportLine): "qr" | "manual" | "uncounted" {
  const counted = Number(line.counted_qty || 0);
  if (counted <= 0) return "uncounted";
  const noteLower = (line.note || "").toLowerCase();
  if (noteLower.includes("ručno") || !line.scanned_at) return "manual";
  return "qr";
}

function getAssetStatusLabel(status?: string | null): string | null {
  switch (status) {
    case "at_event":
      return "Na događaju / reversu";
    case "in_transit":
      return "U transportu";
    case "reserved":
      return "Rezervisano";
    case "in_service":
      return "Na servisu";
    case "damaged":
      return "Oštećeno";
    case "written_off":
      return "Rashodovano";
    default:
      return null;
  }
}

export function InventoryPrintReport({ open, onOpenChange, inventory, lines }: InventoryReportProps) {
  const { settings: companySettings } = useCompanySettings();
  const [reportMode, setReportMode] = useState<ReportMode>("all");
  const [groupByWu, setGroupByWu] = useState(true);
  const [showFinancials, setShowFinancials] = useState(false);
  const [showMetaForm, setShowMetaForm] = useState(false);

  const defaultReportNum = useMemo(() => {
    const yr = new Date(inventory.started_at || Date.now()).getFullYear();
    return `POP-${yr}-${inventory.id.slice(0, 6).toUpperCase()}`;
  }, [inventory.id, inventory.started_at]);

  const storageKey = `audit_report_meta_${inventory.id}`;

  const [meta, setMeta] = useState<AuditReportMeta>(() => {
    const fallback: AuditReportMeta = {
      reportNumber: defaultReportNum,
      place: companySettings.city || "",
      chairperson: "",
      member1: "",
      responsiblePerson: "",
      conclusion: "",
    };
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        return { ...fallback, ...JSON.parse(raw) };
      }
    } catch {
      // Ignore storage errors
    }
    return fallback;
  });

  useEffect(() => {
    if (!meta.place && companySettings.city) {
      setMeta((prev) => ({ ...prev, place: prev.place || companySettings.city }));
    }
  }, [companySettings.city, meta.place]);

  const updateMeta = <K extends keyof AuditReportMeta>(key: K, val: AuditReportMeta[K]) => {
    setMeta((prev) => {
      const next = { ...prev, [key]: val };
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const sortedLines = useMemo(() => {
    return [...lines].sort((a, b) => {
      const wuA = a.assets?.work_units?.code ?? "ZZZ";
      const wuB = b.assets?.work_units?.code ?? "ZZZ";
      if (wuA !== wuB) return wuA.localeCompare(wuB);
      return (a.assets?.code ?? "").localeCompare(b.assets?.code ?? "");
    });
  }, [lines]);

  const stats = useMemo(() => {
    let exp = 0;
    let cnt = 0;
    let missing = 0;
    let surplus = 0;
    let missingOnRevers = 0;
    let missingInService = 0;
    let missingUnexplained = 0;

    let purchaseTotal = 0;
    let writtenOffTotal = 0;
    let currentTotal = 0;
    let missVal = 0;
    let surpVal = 0;

    let qrItems = 0;
    let manualItems = 0;
    let uncountedItems = 0;
    let diffItemsCount = 0;
    const isCompletedAudit = inventory.status === "completed";

    const writeOffCandidates: Array<{
      line: InventoryReportLine;
      missingQty: number;
      purchaseVal: number;
      currentVal: number;
    }> = [];
    let writeOffMissingQty = 0;
    let writeOffPurchaseTotal = 0;
    let writeOffCurrentTotal = 0;

    const wuMap = new Map<
      string,
      {
        key: string;
        label: string;
        code: string;
        items: number;
        expected: number;
        counted: number;
        missing: number;
        surplus: number;
        currentVal: number;
      }
    >();

    sortedLines.forEach((l) => {
      const e = Number(l.expected_qty || 0);
      const c = Number(l.counted_qty || 0);
      const diff = Math.round((c - e) * 1000) / 1000;
      exp += e;
      cnt += c;
      if (diff !== 0) diffItemsCount += 1;

      const purVal = Number(l.assets?.purchase_value ?? 0);
      const wrVal = Number(l.assets?.written_off_value ?? 0);
      const curVal = Number(l.assets?.current_value ?? 0);
      purchaseTotal += purVal;
      writtenOffTotal += wrVal;
      currentTotal += curVal;

      const baseQty = e > 0 ? e : Math.max(1, Number(l.assets?.quantity ?? 1));
      const unitVal = curVal / baseQty;

      if (diff < 0) {
        const missQty = -diff;
        missing += missQty;
        const lineMissVal = Math.round(missQty * unitVal);
        missVal += lineMissVal;

        const st = l.assets?.status;
        if (st === "at_event" || st === "in_transit" || st === "reserved") {
          missingOnRevers += missQty;
        } else if (st === "in_service") {
          missingInService += missQty;
        } else {
          missingUnexplained += missQty;
        }
      } else if (diff > 0) {
        surplus += diff;
        surpVal += Math.round(diff * unitVal);
      }

      const resolution = getAuditLineResolution({
        expectedQty: e,
        countedQty: c,
        assetStatus: l.assets?.status,
        note: l.note,
        auditCompleted: isCompletedAudit,
      });
      if (resolution.kind === "write_off_proposal" && diff < 0) {
        const missQty = -diff;
        const unitPur = purVal / baseQty;
        const missPurVal = Math.round(missQty * unitPur);
        const missCurVal = Math.round(missQty * unitVal);
        writeOffCandidates.push({
          line: l,
          missingQty: missQty,
          purchaseVal: missPurVal,
          currentVal: missCurVal,
        });
        writeOffMissingQty += missQty;
        writeOffPurchaseTotal += missPurVal;
        writeOffCurrentTotal += missCurVal;
      }

      const method = getLineVerificationMethod(l);
      if (method === "qr") qrItems += 1;
      else if (method === "manual") manualItems += 1;
      else uncountedItems += 1;

      const wuCode = l.assets?.work_units?.code ?? "ZZZ";
      const wuLabel = l.assets?.work_units
        ? formatWorkUnitLabel(l.assets.work_units)
        : "Bez radne jedinice";
      const key = l.assets?.work_unit_id ?? "__none";
      const entry = wuMap.get(key) ?? {
        key,
        label: wuLabel,
        code: wuCode,
        items: 0,
        expected: 0,
        counted: 0,
        missing: 0,
        surplus: 0,
        currentVal: 0,
      };
      entry.items += 1;
      entry.expected += e;
      entry.counted += c;
      entry.currentVal += curVal;
      if (diff < 0) entry.missing += -diff;
      if (diff > 0) entry.surplus += diff;
      wuMap.set(key, entry);
    });

    const summary = Array.from(wuMap.values()).sort((a, b) => a.code.localeCompare(b.code));
    return {
      totalExpected: exp,
      totalCounted: cnt,
      totalMissing: missing,
      totalSurplus: surplus,
      missingOnRevers: Math.round(missingOnRevers * 1000) / 1000,
      missingInService: Math.round(missingInService * 1000) / 1000,
      missingUnexplained: Math.round(missingUnexplained * 1000) / 1000,
      purchaseTotal: Math.round(purchaseTotal),
      writtenOffTotal: Math.round(writtenOffTotal),
      currentTotal: Math.round(currentTotal),
      missingValue: Math.round(missVal),
      surplusValue: Math.round(surpVal),
      qrItems,
      manualItems,
      uncountedItems,
      diffItemsCount,
      writeOffCandidates,
      writeOffMissingQty: Math.round(writeOffMissingQty * 1000) / 1000,
      writeOffPurchaseTotal: Math.round(writeOffPurchaseTotal),
      writeOffCurrentTotal: Math.round(writeOffCurrentTotal),
      workUnitSummary: summary,
    };
  }, [sortedLines, inventory.status]);

  const displayedLines = useMemo(() => {
    if (reportMode === "summary") return [];
    if (reportMode === "diffs") {
      return sortedLines.filter((l) => Number(l.counted_qty || 0) !== Number(l.expected_qty || 0));
    }
    return sortedLines;
  }, [sortedLines, reportMode]);

  const groupedDisplayedLines = useMemo(() => {
    if (!groupByWu || displayedLines.length === 0) return [];
    const groups = new Map<
      string,
      {
        key: string;
        code: string;
        label: string;
        items: InventoryReportLine[];
        expectedSum: number;
        countedSum: number;
        diffSum: number;
        currentValSum: number;
      }
    >();

    displayedLines.forEach((l) => {
      const wu = l.assets?.work_units;
      const key = l.assets?.work_unit_id ?? "__none";
      const code = wu?.code ?? "ZZZ";
      const label = wu ? formatWorkUnitLabel(wu) : "Bez radne jedinice";
      const entry = groups.get(key) ?? {
        key,
        code,
        label,
        items: [],
        expectedSum: 0,
        countedSum: 0,
        diffSum: 0,
        currentValSum: 0,
      };
      const e = Number(l.expected_qty || 0);
      const c = Number(l.counted_qty || 0);
      entry.items.push(l);
      entry.expectedSum += e;
      entry.countedSum += c;
      entry.diffSum += Math.round((c - e) * 1000) / 1000;
      entry.currentValSum += Number(l.assets?.current_value ?? 0);
      groups.set(key, entry);
    });

    return Array.from(groups.values()).sort((a, b) => a.code.localeCompare(b.code));
  }, [displayedLines, groupByWu]);

  const accuracyRate = stats.totalExpected > 0
    ? Math.max(0, Math.round(((stats.totalExpected - stats.totalMissing) / stats.totalExpected) * 100))
    : 100;

  const totalItems = lines.length || 1;
  const qrPct = Math.round((stats.qrItems / totalItems) * 100);
  const manualPct = Math.round((stats.manualItems / totalItems) * 100);

  const handlePrint = () => {
    window.print();
  };

  const handleExportReportCsv = () => {
    const rows = reportMode === "diffs" ? displayedLines : sortedLines;
    if (!rows.length) {
      toast.error("Nema stavki za izvoz.");
      return;
    }

    exportCsv(`izvestaj-popisa-${meta.reportNumber}-${new Date().toISOString().slice(0, 10)}`, rows, [
      { header: "Broj zapisnika", value: () => meta.reportNumber },
      { header: "Radna jedinica", value: (l) => (l.assets?.work_units ? formatWorkUnitLabel(l.assets.work_units) : "Bez RJ") },
      { header: "Šifra", value: (l) => l.assets?.code ?? "" },
      { header: "Naziv opreme", value: (l) => l.assets?.name ?? "" },
      { header: "Serijski broj", value: (l) => l.assets?.serial_number ?? "" },
      { header: "Status u sistemu", value: (l) => getAssetStatusLabel(l.assets?.status) ?? "Dostupno" },
      {
        header: "Način provere",
        value: (l) => {
          const m = getLineVerificationMethod(l);
          return m === "qr" ? "QR / Skener" : m === "manual" ? "Ručno (bez QR)" : "Nepopisano";
        },
      },
      { header: "JM", value: (l) => l.assets?.unit ?? "kom" },
      { header: "Knjigovodstveno", value: (l) => formatQty(l.expected_qty ?? 0) },
      { header: "Popisano", value: (l) => formatQty(l.counted_qty ?? 0) },
      {
        header: "Razlika",
        value: (l) => formatQty(Math.round((Number(l.counted_qty ?? 0) - Number(l.expected_qty ?? 0)) * 1000) / 1000),
      },
      { header: "Nabavna vrednost", value: (l) => Math.round(Number(l.assets?.purchase_value ?? 0)) },
      { header: "Otpisana vrednost", value: (l) => Math.round(Number(l.assets?.written_off_value ?? 0)) },
      { header: "Sadašnja vrednost", value: (l) => Math.round(Number(l.assets?.current_value ?? 0)) },
      {
        header: "Predlog komisije",
        value: (l) =>
          getAuditLineResolution({
            expectedQty: Number(l.expected_qty ?? 0),
            countedQty: Number(l.counted_qty ?? 0),
            assetStatus: l.assets?.status,
            note: l.note,
            auditCompleted: inventory.status === "completed",
          }).label,
      },
      { header: "Napomena", value: (l) => l.note ?? "" },
    ]);
    toast.success("Kompletan CSV izveštaj je preuzet!");
  };

  const renderLineRow = (l: InventoryReportLine, rowNumber: number, hideWuCol: boolean) => {
    const expected = Number(l.expected_qty || 0);
    const counted = Number(l.counted_qty || 0);
    const diff = Math.round((counted - expected) * 1000) / 1000;
    const asset = l.assets;
    const unit = asset?.unit || "kom";
    const wuLabel = asset?.work_units ? formatWorkUnitLabel(asset.work_units) : null;
    const statusLabel = getAssetStatusLabel(asset?.status);
    const method = getLineVerificationMethod(l);
    const methodLabel = method === "qr" ? "QR" : method === "manual" ? "Ručno" : "Nepopisano";
    const baseQty = expected > 0 ? expected : Math.max(1, Number(asset?.quantity ?? 1));
    const diffVal = Math.round(diff * (Number(asset?.current_value ?? 0) / baseQty));

    return (
      <tr
        key={l.id}
        className={`border-b border-slate-200 ${
          diff < 0 ? "bg-rose-50/40" : diff > 0 ? "bg-amber-50/40" : "hover:bg-slate-50"
        }`}
      >
        <td className="p-1.5 border border-slate-300 text-center text-slate-500">{rowNumber}</td>
        <td className="p-1.5 border border-slate-300 font-mono font-bold text-slate-800">{asset?.code || "—"}</td>
        <td className="p-1.5 border border-slate-300">
          <div className="font-bold text-slate-900">{asset?.name || "Nepoznat artikal"}</div>
          <div className="flex flex-wrap items-center gap-2 text-[9px] text-slate-500">
            {asset?.serial_number && <span className="font-mono">S/N: {asset.serial_number}</span>}
            {statusLabel && diff < 0 && (
              <span className="px-1 py-0.2 rounded bg-sky-100 text-sky-800 font-semibold border border-sky-200">
                {statusLabel}
              </span>
            )}
          </div>
        </td>
        {!hideWuCol && (
          <td className="p-1.5 border border-slate-300 text-slate-600">
            {wuLabel ? <span className="font-semibold text-slate-800">{wuLabel}</span> : "—"}
          </td>
        )}
        <td className="p-1.5 border border-slate-300 text-center font-mono text-slate-600 uppercase">{unit}</td>
        <td className="p-1.5 border border-slate-300 text-center font-mono font-medium">{formatQty(expected)}</td>
        <td className="p-1.5 border border-slate-300 text-center font-mono font-bold text-slate-900">{formatQty(counted)}</td>
        <td className="p-1.5 border border-slate-300 text-center font-mono font-bold">
          {diff === 0 ? (
            <span className="text-slate-400">0</span>
          ) : diff > 0 ? (
            <span className="text-amber-700">+{formatQty(diff)}</span>
          ) : (
            <span className="text-rose-700">{formatQty(diff)}</span>
          )}
        </td>
        {showFinancials && (
          <td className="p-1.5 border border-slate-300 text-right font-mono">
            {diff === 0 ? formatRSD(Number(asset?.current_value ?? 0)) : formatRSD(diffVal)}
          </td>
        )}
        <td className="p-1.5 border border-slate-300 text-slate-600">
          <span className="font-semibold text-slate-800 mr-1">[{methodLabel}]</span>
          <span className="italic">
            {l.note || (diff < 0 ? "Nedostaje" : diff > 0 ? "Višak" : "U redu")}
          </span>
        </td>
      </tr>
    );
  };

  const showGroupedTable = groupByWu && groupedDisplayedLines.length > 0;
  const colSpanBase = (showGroupedTable ? 8 : 9) + (showFinancials ? 1 : 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto p-0 print:p-0 print:border-none print:shadow-none print:max-w-none print:max-h-none">
        {/* Modal Action Bar (Hidden on print) */}
        <div className="sticky top-0 z-20 flex flex-col border-b border-border bg-background/95 backdrop-blur print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground shrink-0">
              <FileText className="h-4 w-4 text-primary" />
              Zapisnik i izveštaj popisa
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* 3-Mode Report Switcher */}
              <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setReportMode("summary")}
                  className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                    reportMode === "summary" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Rekapitulacija
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode("diffs")}
                  className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                    reportMode === "diffs" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Samo razlike ({stats.diffItemsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode("all")}
                  className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                    reportMode === "all" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Sve stavke ({lines.length})
                </button>
              </div>

              {reportMode !== "summary" && stats.workUnitSummary.length > 0 && (
                <button
                  type="button"
                  onClick={() => setGroupByWu((v) => !v)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition flex items-center gap-1 cursor-pointer ${
                    groupByWu
                      ? "bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400"
                      : "bg-muted/40 border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5" />
                  Po RJ
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowFinancials((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                  showFinancials
                    ? "bg-primary/15 border-primary/40 text-primary"
                    : "bg-muted/40 border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                Vrednost ({companySettings.currency || "RSD"})
              </button>

              <button
                type="button"
                onClick={() => setShowMetaForm((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition flex items-center gap-1.5 cursor-pointer ${
                  showMetaForm
                    ? "bg-primary/15 border-primary/40 text-primary"
                    : "bg-muted/40 border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                Komisija i zaključak
              </button>

              <Button size="sm" variant="outline" onClick={handleExportReportCsv} className="gap-1.5">
                <FileDown className="h-4 w-4" />
                CSV
              </Button>

              <Button size="sm" onClick={handlePrint} className="gap-2">
                <Printer className="h-4 w-4" />
                Štampaj / PDF
              </Button>
            </div>
          </div>

          {/* Collapsible Commission & Conclusion Form */}
          {showMetaForm && (
            <div className="px-4 sm:px-6 py-3.5 border-t border-border/70 bg-muted/30 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="space-y-1">
                <Label className="text-[11px]">Broj zapisnika</Label>
                <Input
                  value={meta.reportNumber}
                  onChange={(e) => updateMeta("reportNumber", e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">Mesto sastavljanja</Label>
                <Input
                  value={meta.place}
                  onChange={(e) => updateMeta("place", e.target.value)}
                  placeholder="npr. Kragujevac"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">Predsednik komisije</Label>
                <Input
                  value={meta.chairperson}
                  onChange={(e) => updateMeta("chairperson", e.target.value)}
                  placeholder="Ime i prezime"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">Član komisije</Label>
                <Input
                  value={meta.member1}
                  onChange={(e) => updateMeta("member1", e.target.value)}
                  placeholder="Ime i prezime"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">Odgovorno lice magacina / RJ</Label>
                <Input
                  value={meta.responsiblePerson}
                  onChange={(e) => updateMeta("responsiblePerson", e.target.value)}
                  placeholder="Ime i prezime"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                <Label className="text-[11px]">Zaključak i predlog mera komisije</Label>
                <Textarea
                  value={meta.conclusion}
                  onChange={(e) => updateMeta("conclusion", e.target.value)}
                  placeholder="npr. Komisija predlaže usklađivanje stanja po popisu, proveru stavki na aktivnim reversima i obeležavanje krupne opreme QR nalepnicama..."
                  rows={2}
                  className="text-xs min-h-[52px]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Printable Document Area */}
        <div className="p-6 md:p-10 bg-white text-slate-900 font-sans text-xs print:p-0">
          <style dangerouslySetInnerHTML={{ __html: `
            @media print {
              body * { visibility: hidden; }
              #printable-audit-report, #printable-audit-report * { visibility: visible; }
              #printable-audit-report { position: absolute; left: 0; top: 0; width: 100%; }
              #printable-audit-report thead { display: table-header-group; }
              #printable-audit-report tr { break-inside: avoid; }
              .page-break-inside-avoid { break-inside: avoid; }
              @page { size: A4; margin: 12mm 14mm; }
            }
          `}} />

          <div id="printable-audit-report" className="space-y-5">
            {/* BLOK 1: Zvanično zaglavlje */}
            <div className="border-b-2 border-slate-900 pb-4 flex justify-between items-start gap-4">
              <div className="flex items-start gap-3">
                {companySettings.logo_url && (
                  <img
                    src={companySettings.logo_url}
                    alt={companySettings.name}
                    className="h-11 w-auto max-w-[90px] object-contain shrink-0"
                  />
                )}
                <div>
                  <div className="text-[11px] font-bold text-slate-800 uppercase tracking-wider mb-0.5">
                    {companySettings.name}
                    {companySettings.pib ? ` | PIB: ${companySettings.pib}` : ""}
                    {companySettings.mb ? ` | MB: ${companySettings.mb}` : ""}
                  </div>
                  {(companySettings.address || companySettings.city) && (
                    <div className="text-[10px] text-slate-500 mb-1.5">
                      {[companySettings.address, companySettings.city].filter(Boolean).join(", ")}
                    </div>
                  )}
                  <h1 className="text-xl font-black tracking-tight text-slate-900 uppercase">
                    Zapisnik i Izveštaj o Popisu Opreme
                  </h1>
                  <p className="text-[11px] text-slate-700 mt-0.5 font-semibold">
                    {inventory.name}
                  </p>
                  <p className="text-[10px] text-slate-500 mt-0.5 font-medium">
                    {inventory.type === "regular" ? "REDOVNI GODIŠNJI / PERIODIČNI POPIS" : "VANREDNI KONTROLNI POPIS"}
                    {reportMode === "summary"
                      ? " — ZBIRNA REKAPITULACIJA"
                      : reportMode === "diffs"
                      ? " — PREGLED RAZLIKA (MANJAK / VIŠAK)"
                      : ""}
                  </p>
                </div>
              </div>

              <div className="text-right space-y-1 shrink-0">
                <div className="inline-block px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider border border-slate-300 bg-slate-100">
                  {inventory.status === "completed" ? "ZAVRŠEN I ZAKLJUČEN" : inventory.status === "cancelled" ? "OTKAZAN" : "U TOKU (RADNA VERZIJA)"}
                </div>
                <div className="text-[10px] text-slate-600 font-mono font-bold">
                  Br. zapisnika: {meta.reportNumber}
                </div>
                <div className="text-[10px] text-slate-500">
                  Opseg: <strong className="text-slate-800">{inventory.work_units ? formatWorkUnitLabel(inventory.work_units) : "Sve radne jedinice"}</strong>
                </div>
                <div className="text-[10px] text-slate-500">
                  Započeto: <span className="text-slate-800">{formatDateTime(inventory.started_at)}</span>
                </div>
                {inventory.completed_at && (
                  <div className="text-[10px] text-slate-500">
                    Zaključeno: <span className="text-slate-800">{formatDateTime(inventory.completed_at)}</span>
                  </div>
                )}
              </div>
            </div>

            {inventory.notes && (
              <div className="bg-slate-50 border border-slate-200 p-2.5 rounded text-[10px] text-slate-700">
                <span className="font-bold text-slate-900">Zadatak / Instrukcije popisa: </span>
                {inventory.notes}
              </div>
            )}

            {/* BLOK 2: Izvršni rezime */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-4 gap-2.5 text-center">
                <div className="border border-slate-200 bg-slate-50/50 p-2.5 rounded">
                  <div className="text-[9px] uppercase font-bold text-slate-500">Knjigovodstveno</div>
                  <div className="text-base font-black text-slate-900 mt-0.5">{formatQty(stats.totalExpected)}</div>
                  <div className="text-[9px] text-slate-500">{lines.length} pozicija</div>
                </div>
                <div className="border border-emerald-200 bg-emerald-50/50 p-2.5 rounded">
                  <div className="text-[9px] uppercase font-bold text-emerald-800">Fizički popisano</div>
                  <div className="text-base font-black text-emerald-700 mt-0.5">{formatQty(stats.totalCounted)}</div>
                  <div className="text-[9px] text-emerald-700 font-semibold">{accuracyRate}% slaganja</div>
                </div>
                <div className={`border p-2.5 rounded ${stats.totalMissing > 0 ? "border-rose-200 bg-rose-50/50" : "border-slate-200 bg-slate-50/50"}`}>
                  <div className={`text-[9px] uppercase font-bold ${stats.totalMissing > 0 ? "text-rose-800" : "text-slate-500"}`}>Utvrđeni manjak</div>
                  <div className={`text-base font-black mt-0.5 ${stats.totalMissing > 0 ? "text-rose-600" : "text-slate-700"}`}>{formatQty(stats.totalMissing)}</div>
                  <div className="text-[9px] text-slate-500">
                    {stats.totalMissing > 0 && (stats.missingOnRevers > 0 || stats.missingInService > 0)
                      ? `Stvarno: ${formatQty(stats.missingUnexplained)}`
                      : "Komada manje"}
                  </div>
                </div>
                <div className={`border p-2.5 rounded ${stats.totalSurplus > 0 ? "border-amber-200 bg-amber-50/50" : "border-slate-200 bg-slate-50/50"}`}>
                  <div className={`text-[9px] uppercase font-bold ${stats.totalSurplus > 0 ? "text-amber-800" : "text-slate-500"}`}>Utvrđeni višak</div>
                  <div className={`text-base font-black mt-0.5 ${stats.totalSurplus > 0 ? "text-amber-600" : "text-slate-700"}`}>{formatQty(stats.totalSurplus)}</div>
                  <div className="text-[9px] text-slate-500">Vanredno / preko stanja</div>
                </div>
              </div>

              {/* Statusna analiza manjka (odvajanje opreme na reversu/servisu od pravog manjka) */}
              {stats.totalMissing > 0 && (stats.missingOnRevers > 0 || stats.missingInService > 0) && (
                <div className="border border-sky-200 bg-sky-50/60 px-3 py-2 rounded text-[10px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-sky-900">Struktura utvrđenog manjka ({formatQty(stats.totalMissing)}):</span>
                  <div className="flex flex-wrap items-center gap-3 font-mono">
                    {stats.missingOnRevers > 0 && (
                      <span>
                        Na reversu / događaju: <strong className="text-sky-800">{formatQty(stats.missingOnRevers)}</strong>
                      </span>
                    )}
                    {stats.missingInService > 0 && (
                      <span>
                        Na servisu: <strong className="text-amber-800">{formatQty(stats.missingInService)}</strong>
                      </span>
                    )}
                    <span>
                      Predlog za otpis / rashod: <strong className="text-rose-700">{formatQty(stats.missingUnexplained)}</strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Sažetak predloga za otpis / rashodovanje */}
              {stats.writeOffCandidates.length > 0 && (
                <div className="border border-rose-300 bg-rose-50/70 px-3 py-2 rounded text-[10px] text-rose-950 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">
                    Predlog za otpis / rashodovanje opreme: {stats.writeOffCandidates.length} pozicija ({formatQty(stats.writeOffMissingQty)} kom. manjka)
                  </span>
                  {showFinancials && (
                    <span className="font-mono">
                      Nabavna: <strong>{formatRSD(stats.writeOffPurchaseTotal)}</strong> · Sadašnja: <strong>{formatRSD(stats.writeOffCurrentTotal)}</strong>
                    </span>
                  )}
                </div>
              )}

              {/* Način verifikacije (QR vs Ručno vs Nepopisano) */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] border border-slate-200 px-3 py-1.5 rounded bg-slate-50">
                <span className="font-semibold text-slate-700">Metodologija verifikacije stavki:</span>
                <div className="flex flex-wrap items-center gap-3 font-mono">
                  <span>
                    QR / skener: <strong className="text-slate-900">{stats.qrItems}</strong> ({qrPct}%)
                  </span>
                  <span>
                    Ručno (bez QR): <strong className="text-slate-900">{stats.manualItems}</strong> ({manualPct}%)
                  </span>
                  <span>
                    Nepopisano: <strong className={stats.uncountedItems > 0 ? "text-rose-700" : "text-slate-900"}>{stats.uncountedItems}</strong>
                  </span>
                </div>
              </div>

              {/* Finansijska rekapitulacija */}
              {showFinancials && (
                <div className="grid grid-cols-5 gap-2 text-center">
                  <div className="border border-slate-200 bg-slate-50/50 p-2 rounded">
                    <div className="text-[8px] uppercase font-bold text-slate-500">Nabavna vr.</div>
                    <div className="text-[11px] font-black text-slate-800 mt-0.5 font-mono">{formatRSD(stats.purchaseTotal)}</div>
                  </div>
                  <div className="border border-slate-200 bg-slate-50/50 p-2 rounded">
                    <div className="text-[8px] uppercase font-bold text-slate-500">Otpisana vr.</div>
                    <div className="text-[11px] font-black text-slate-700 mt-0.5 font-mono">{formatRSD(stats.writtenOffTotal)}</div>
                  </div>
                  <div className="border border-emerald-200 bg-emerald-50/40 p-2 rounded">
                    <div className="text-[8px] uppercase font-bold text-emerald-800">Sadašnja vr.</div>
                    <div className="text-[11px] font-black text-emerald-800 mt-0.5 font-mono">{formatRSD(stats.currentTotal)}</div>
                  </div>
                  <div className={`border p-2 rounded ${stats.missingValue > 0 ? "border-rose-200 bg-rose-50/40" : "border-slate-200 bg-slate-50/50"}`}>
                    <div className="text-[8px] uppercase font-bold text-slate-600">Vrednost manjka</div>
                    <div className={`text-[11px] font-black mt-0.5 font-mono ${stats.missingValue > 0 ? "text-rose-700" : "text-slate-700"}`}>
                      {formatRSD(stats.missingValue)}
                    </div>
                  </div>
                  <div className={`border p-2 rounded ${stats.surplusValue > 0 ? "border-amber-200 bg-amber-50/40" : "border-slate-200 bg-slate-50/50"}`}>
                    <div className="text-[8px] uppercase font-bold text-slate-600">Vrednost viška</div>
                    <div className={`text-[11px] font-black mt-0.5 font-mono ${stats.surplusValue > 0 ? "text-amber-700" : "text-slate-700"}`}>
                      {formatRSD(stats.surplusValue)}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* BLOK 3: Rekapitulacija po radnim jedinicama */}
            {stats.workUnitSummary.length > 0 && (
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-900 mb-1.5">
                  Rekapitulacija po radnim jedinicama
                </div>
                <table className="w-full border-collapse border border-slate-300 text-[10px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 uppercase font-bold border-b border-slate-300">
                      <th className="p-1.5 border border-slate-300 text-left">Radna jedinica</th>
                      <th className="p-1.5 border border-slate-300 text-center w-14">Stavki</th>
                      <th className="p-1.5 border border-slate-300 text-center w-16">Knjig.</th>
                      <th className="p-1.5 border border-slate-300 text-center w-16">Popisano</th>
                      <th className="p-1.5 border border-slate-300 text-center w-16">Manjak</th>
                      <th className="p-1.5 border border-slate-300 text-center w-16">Višak</th>
                      <th className="p-1.5 border border-slate-300 text-center w-14">Slag.</th>
                      {showFinancials && (
                        <th className="p-1.5 border border-slate-300 text-right w-24">Sadašnja vr.</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {stats.workUnitSummary.map((wu) => {
                      const wuAcc = wu.expected > 0
                        ? Math.max(0, Math.round(((wu.expected - wu.missing) / wu.expected) * 100))
                        : 100;
                      return (
                        <tr key={wu.key} className="border-b border-slate-200">
                          <td className="p-1.5 border border-slate-300 font-semibold text-slate-800">{wu.label}</td>
                          <td className="p-1.5 border border-slate-300 text-center font-mono">{wu.items}</td>
                          <td className="p-1.5 border border-slate-300 text-center font-mono">{formatQty(wu.expected)}</td>
                          <td className="p-1.5 border border-slate-300 text-center font-mono font-bold">{formatQty(wu.counted)}</td>
                          <td className={`p-1.5 border border-slate-300 text-center font-mono font-bold ${wu.missing > 0 ? "text-rose-700" : "text-slate-400"}`}>
                            {formatQty(wu.missing)}
                          </td>
                          <td className={`p-1.5 border border-slate-300 text-center font-mono font-bold ${wu.surplus > 0 ? "text-amber-700" : "text-slate-400"}`}>
                            {wu.surplus > 0 ? `+${formatQty(wu.surplus)}` : "0"}
                          </td>
                          <td className="p-1.5 border border-slate-300 text-center font-mono">{wuAcc}%</td>
                          {showFinancials && (
                            <td className="p-1.5 border border-slate-300 text-right font-mono">{formatRSD(Math.round(wu.currentVal))}</td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-bold border-t-2 border-slate-400">
                      <td className="p-1.5 border border-slate-300 text-left uppercase">Ukupno sve radne jedinice</td>
                      <td className="p-1.5 border border-slate-300 text-center font-mono">{lines.length}</td>
                      <td className="p-1.5 border border-slate-300 text-center font-mono">{formatQty(stats.totalExpected)}</td>
                      <td className="p-1.5 border border-slate-300 text-center font-mono">{formatQty(stats.totalCounted)}</td>
                      <td className="p-1.5 border border-slate-300 text-center font-mono text-rose-700">{formatQty(stats.totalMissing)}</td>
                      <td className="p-1.5 border border-slate-300 text-center font-mono text-amber-700">
                        {stats.totalSurplus > 0 ? `+${formatQty(stats.totalSurplus)}` : "0"}
                      </td>
                      <td className="p-1.5 border border-slate-300 text-center font-mono">{accuracyRate}%</td>
                      {showFinancials && (
                        <td className="p-1.5 border border-slate-300 text-right font-mono">{formatRSD(stats.currentTotal)}</td>
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {/* BLOK 4: Specifikacija popisnih stavki */}
            {reportMode !== "summary" && (
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-900 mb-1.5">
                  Specifikacija popisnih stavki ({displayedLines.length} artikala{reportMode === "diffs" ? ` od ${lines.length}` : ""})
                </div>
                {displayedLines.length === 0 ? (
                  <div className="p-4 border border-slate-200 rounded text-center text-slate-500">
                    Nema utvrđenih razlika — sve stavke se slažu sa knjigovodstvenim stanjem.
                  </div>
                ) : (
                  <table className="w-full border-collapse border border-slate-300 text-[10px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800 uppercase font-bold border-b border-slate-300">
                        <th className="p-1.5 border border-slate-300 text-center w-8">#</th>
                        <th className="p-1.5 border border-slate-300 text-left w-22">Šifra</th>
                        <th className="p-1.5 border border-slate-300 text-left">Naziv opreme</th>
                        {!showGroupedTable && (
                          <th className="p-1.5 border border-slate-300 text-left w-28">Radna jedinica</th>
                        )}
                        <th className="p-1.5 border border-slate-300 text-center w-10">JM</th>
                        <th className="p-1.5 border border-slate-300 text-center w-13">Knjig.</th>
                        <th className="p-1.5 border border-slate-300 text-center w-13">Stvarno</th>
                        <th className="p-1.5 border border-slate-300 text-center w-13">Razl.</th>
                        {showFinancials && (
                          <th className="p-1.5 border border-slate-300 text-right w-22">Vrednost</th>
                        )}
                        <th className="p-1.5 border border-slate-300 text-left w-36">Način / Napomena</th>
                      </tr>
                    </thead>
                    <tbody>
                      {showGroupedTable
                        ? (() => {
                            let runningIndex = 0;
                            return groupedDisplayedLines.map((grp) => (
                              <Fragment key={grp.key}>
                                <tr className="bg-slate-100/90 border-y border-slate-300">
                                  <td colSpan={colSpanBase} className="p-1.5 font-bold text-slate-900">
                                    {grp.label} <span className="font-normal text-slate-500 ml-1">({grp.items.length} stavki)</span>
                                  </td>
                                </tr>
                                {grp.items.map((l) => {
                                  runningIndex += 1;
                                  return renderLineRow(l, runningIndex, true);
                                })}
                                <tr key={`sub-${grp.key}`} className="bg-slate-50 font-bold border-b-2 border-slate-300 text-slate-800">
                                  <td colSpan={4} className="p-1.5 border border-slate-300 text-right uppercase text-[9px]">
                                    Međuzbir — {grp.label}:
                                  </td>
                                  <td className="p-1.5 border border-slate-300 text-center font-mono">{formatQty(grp.expectedSum)}</td>
                                  <td className="p-1.5 border border-slate-300 text-center font-mono">{formatQty(grp.countedSum)}</td>
                                  <td className="p-1.5 border border-slate-300 text-center font-mono">
                                    {grp.diffSum > 0 ? `+${formatQty(grp.diffSum)}` : formatQty(grp.diffSum)}
                                  </td>
                                  {showFinancials && (
                                    <td className="p-1.5 border border-slate-300 text-right font-mono">
                                      {formatRSD(Math.round(grp.currentValSum))}
                                    </td>
                                  )}
                                  <td className="p-1.5 border border-slate-300" />
                                </tr>
                              </Fragment>
                            ));
                          })()
                        : displayedLines.map((l, idx) => renderLineRow(l, idx + 1, false))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* BLOK 4B: Poseban prilog — Predlog za otpis i rashodovanje opreme */}
            {stats.writeOffCandidates.length > 0 && (
              <div className="page-break-inside-avoid">
                <div className="text-xs font-bold uppercase tracking-wider text-rose-900 mb-1.5">
                  Predlog za otpis i rashodovanje opreme ({stats.writeOffCandidates.length} pozicija)
                </div>
                <table className="w-full border-collapse border border-rose-300 text-[10px]">
                  <thead>
                    <tr className="bg-rose-50 text-rose-950 uppercase font-bold border-b border-rose-300">
                      <th className="p-1.5 border border-rose-300 text-center w-8">#</th>
                      <th className="p-1.5 border border-rose-300 text-left w-22">Šifra</th>
                      <th className="p-1.5 border border-rose-300 text-left">Naziv opreme</th>
                      <th className="p-1.5 border border-rose-300 text-left w-28">Radna jedinica</th>
                      <th className="p-1.5 border border-rose-300 text-center w-10">JM</th>
                      <th className="p-1.5 border border-rose-300 text-center w-13">Knjig.</th>
                      <th className="p-1.5 border border-rose-300 text-center w-13">Popis.</th>
                      <th className="p-1.5 border border-rose-300 text-center w-15">Za otpis</th>
                      {showFinancials && (
                        <>
                          <th className="p-1.5 border border-rose-300 text-right w-22">Nabavna vr.</th>
                          <th className="p-1.5 border border-rose-300 text-right w-22">Sadašnja vr.</th>
                        </>
                      )}
                      <th className="p-1.5 border border-rose-300 text-left w-36">Napomena / Razlog</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.writeOffCandidates.map((item, idx) => {
                      const l = item.line;
                      const asset = l.assets;
                      const expected = Number(l.expected_qty || 0);
                      const counted = Number(l.counted_qty || 0);
                      const wuLabel = asset?.work_units ? formatWorkUnitLabel(asset.work_units) : "—";
                      return (
                        <tr key={`wo-${l.id}`} className="border-b border-rose-200 bg-white">
                          <td className="p-1.5 border border-rose-200 text-center text-slate-500">{idx + 1}</td>
                          <td className="p-1.5 border border-rose-200 font-mono font-bold text-slate-800">{asset?.code || "—"}</td>
                          <td className="p-1.5 border border-rose-200">
                            <div className="font-bold text-slate-900">{asset?.name || "Nepoznat artikal"}</div>
                            {asset?.serial_number && (
                              <div className="text-[9px] text-slate-500 font-mono">S/N: {asset.serial_number}</div>
                            )}
                          </td>
                          <td className="p-1.5 border border-rose-200 text-slate-700">{wuLabel}</td>
                          <td className="p-1.5 border border-rose-200 text-center font-mono uppercase">{asset?.unit || "kom"}</td>
                          <td className="p-1.5 border border-rose-200 text-center font-mono">{formatQty(expected)}</td>
                          <td className="p-1.5 border border-rose-200 text-center font-mono">{formatQty(counted)}</td>
                          <td className="p-1.5 border border-rose-200 text-center font-mono font-bold text-rose-700">
                            {formatQty(item.missingQty)}
                          </td>
                          {showFinancials && (
                            <>
                              <td className="p-1.5 border border-rose-200 text-right font-mono">{formatRSD(item.purchaseVal)}</td>
                              <td className="p-1.5 border border-rose-200 text-right font-mono">{formatRSD(item.currentVal)}</td>
                            </>
                          )}
                          <td className="p-1.5 border border-rose-200 text-slate-700 italic">
                            {l.note || "Utvrđen manjak po popisu"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-rose-50 font-bold border-t-2 border-rose-300 text-rose-950">
                      <td colSpan={7} className="p-1.5 border border-rose-300 text-right uppercase text-[9px]">
                        Ukupno predloženo za otpis / rashod:
                      </td>
                      <td className="p-1.5 border border-rose-300 text-center font-mono text-rose-700">
                        {formatQty(stats.writeOffMissingQty)}
                      </td>
                      {showFinancials && (
                        <>
                          <td className="p-1.5 border border-rose-300 text-right font-mono">{formatRSD(stats.writeOffPurchaseTotal)}</td>
                          <td className="p-1.5 border border-rose-300 text-right font-mono">{formatRSD(stats.writeOffCurrentTotal)}</td>
                        </>
                      )}
                      <td className="p-1.5 border border-rose-300" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {/* BLOK 5: Zaključak komisije i potpisi */}
            <div className="pt-5 border-t border-slate-300 mt-6 page-break-inside-avoid space-y-5">
              <div>
                <div className="text-[11px] font-bold text-slate-900 mb-1.5 uppercase tracking-wider">
                  Zaključak i izjava popisne komisije:
                </div>
                {meta.conclusion.trim() ? (
                  <p className="text-[10px] text-slate-800 leading-relaxed border border-slate-200 bg-slate-50 p-2.5 rounded whitespace-pre-line">
                    {meta.conclusion}
                  </p>
                ) : (
                  <p className="text-[10px] text-slate-600 leading-relaxed">
                    Komisija za popis ovim potvrđuje da je izvršila fizičko brojanje i utvrđivanje stvarnog stanja opreme
                    (kombinacijom QR/barkod skeniranja i ručne provere na terenu), te da su svi podaci uneti u ovaj zapisnik
                    tačni, potpuni i verodostojni.
                    {stats.writeOffCandidates.length > 0 && (
                      <>
                        {" "}Za {stats.writeOffCandidates.length} pozicija kod kojih je utvrđen manjak (ukupno{" "}
                        {formatQty(stats.writeOffMissingQty)} kom.) i koje nisu na aktivnom reversu niti servisu, komisija
                        predlaže pokretanje postupka otpisa / rashodovanja i dostavljanje zapisnika rukovodstvu i računovodstvu
                        na konačnu odluku.
                      </>
                    )}
                  </p>
                )}
              </div>

              {(meta.place || inventory.completed_at) && (
                <div className="text-[10px] text-slate-600">
                  Mesto i datum sastavljanja:{" "}
                  <strong className="text-slate-800">
                    {meta.place || "________________"}, {formatDateTime(inventory.completed_at || new Date().toISOString())}
                  </strong>
                </div>
              )}

              <div className="grid grid-cols-3 gap-8 pt-4">
                <div className="text-center space-y-2">
                  <div className="border-b border-slate-400 h-10 flex items-end justify-center pb-1 text-[10px] font-semibold text-slate-800">
                    {meta.chairperson || ""}
                  </div>
                  <div className="text-[10px] text-slate-600">
                    <strong className="block text-slate-800">Predsednik komisije</strong>
                    {meta.chairperson ? "(Potpis)" : "(Ime, prezime i potpis)"}
                  </div>
                </div>

                <div className="text-center space-y-2">
                  <div className="border-b border-slate-400 h-10 flex items-end justify-center pb-1 text-[10px] font-semibold text-slate-800">
                    {meta.member1 || ""}
                  </div>
                  <div className="text-[10px] text-slate-600">
                    <strong className="block text-slate-800">Član komisije</strong>
                    {meta.member1 ? "(Potpis)" : "(Ime, prezime i potpis)"}
                  </div>
                </div>

                <div className="text-center space-y-2">
                  <div className="border-b border-slate-400 h-10 flex items-end justify-center pb-1 text-[10px] font-semibold text-slate-800">
                    {meta.responsiblePerson || ""}
                  </div>
                  <div className="text-[10px] text-slate-600">
                    <strong className="block text-slate-800">Odgovorno lice magacina / RJ</strong>
                    {meta.responsiblePerson ? "(Potpis)" : "(Ime, prezime i potpis)"}
                  </div>
                </div>
              </div>

              {companySettings.show_vendor_on_pdf && (companySettings.vendor_name || companySettings.copyright_text) && (
                <div className="pt-3 border-t border-slate-200 text-[9px] text-slate-400 flex justify-between">
                  <span>
                    {companySettings.vendor_name} {companySettings.app_version_label ? `· ${companySettings.app_version_label}` : ""}
                  </span>
                  <span>{companySettings.copyright_text}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
