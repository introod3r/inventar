import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, Upload, FileDown } from "lucide-react";
import { downloadCsv } from "@/lib/csv";
import type { Database } from "@/integrations/supabase/types";

type AssetStatus = Database["public"]["Enums"]["asset_status"];

type Row = {
  code: string;
  name: string;
  serial_number?: string | null;
  description?: string | null;
  barcode?: string | null;
  qr_code?: string | null;
  purchase_date?: string | null;
  purchase_value?: number | null;
  written_off_value?: number | null;
  current_value?: number | null;
  depreciation_rate?: number | null;
  quantity?: number | null;
  unit?: string | null;
  status?: AssetStatus | null;
  category_name?: string | null;
  location_name?: string | null;
  work_unit_code?: string | null;
  work_unit_name?: string | null;
};

const VALID_STATUSES: AssetStatus[] = ["available", "reserved", "at_event", "in_transit", "returned", "damaged", "in_service", "written_off"];

function parseNumeric(rawVal: string | undefined): number | null {
  if (!rawVal) return null;
  let s = rawVal.replace(/\s+/g, "").trim();
  if (!s) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (lastComma !== -1) {
    if (/^-?\d{1,3}(,\d{3})+$/.test(s)) {
      s = s.replace(/,/g, "");
    } else {
      s = s.replace(",", ".");
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseDateValue(rawVal: string | undefined): string | null {
  if (!rawVal) return null;
  const s = rawVal.replace(/\s+/g, " ").trim();
  if (!s || s === "/" || s === "/ /" || s === "//") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (!m) return null;
  const day = m[1].padStart(2, "0");
  const month = m[2].padStart(2, "0");
  let year = Number(m[3]);
  if (m[3].length === 2) {
    year = year >= 70 ? 1900 + year : 2000 + year;
  }
  return `${year}-${month}-${day}`;
}

function parseWorkUnitInfo(
  rawCode?: string,
  rawLabel?: string
): { code: string | null; name: string | null } {
  const c = (rawCode || "").trim();
  const l = (rawLabel || "").trim();
  let code: string | null = null;
  let name: string | null = null;

  if (c) {
    code = /^\d+$/.test(c) && c.length < 3 ? c.padStart(3, "0") : c.toUpperCase();
  }
  if (l) {
    const m = l.match(/^(?:RJ\s*:?\s*)?(\d+)\s+(.+)$/i);
    if (m) {
      const parsedCode = m[1].padStart(3, "0");
      if (!code) code = parsedCode;
      name = m[2].trim().toUpperCase();
    } else {
      name = l.replace(/^RJ\s*:?\s*/i, "").trim().toUpperCase();
    }
  }
  if (code && !name) {
    name = `RJ ${code}`;
  }
  return { code, name };
}

// --- CSV parsing (RFC4180-ish, supports ; or , separator, quoted fields) ---
function detectSep(headerLine: string): string {
  const semi = (headerLine.match(/;/g) ?? []).length;
  const com = (headerLine.match(/,/g) ?? []).length;
  return semi >= com ? ";" : ",";
}
function parseCsv(text: string): Record<string, string>[] {
  // strip BOM
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = "";
  let inQ = false;
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = detectSep(firstLine);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === sep) { cur.push(field); field = ""; }
      else if (c === "\r") { /* ignore */ }
      else if (c === "\n") { cur.push(field); rows.push(cur); cur = []; field = ""; }
      else field += c;
    }
  }
  if (field.length > 0 || cur.length > 0) { cur.push(field); rows.push(cur); }
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1)
    .filter((r) => r.some((v) => v.trim() !== ""))
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])));
}

function parseXml(text: string): Record<string, string>[] {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const err = doc.querySelector("parsererror");
  if (err) throw new Error("Neispravan XML fajl");
  // Accept <assets><asset>...</asset></assets> or <items><item>...</item></items>
  const candidates = ["asset", "item", "row", "record"];
  let nodes: Element[] = [];
  for (const tag of candidates) {
    const found = Array.from(doc.getElementsByTagName(tag));
    if (found.length) { nodes = found; break; }
  }
  if (!nodes.length) {
    // fallback: children of root
    nodes = Array.from(doc.documentElement?.children ?? []);
  }
  return nodes.map((n) => {
    const obj: Record<string, string> = {};
    for (const child of Array.from(n.children)) {
      obj[child.tagName.toLowerCase()] = (child.textContent ?? "").trim();
    }
    // also include attributes
    for (const attr of Array.from(n.attributes)) {
      if (!(attr.name in obj)) obj[attr.name.toLowerCase()] = attr.value;
    }
    return obj;
  });
}

function isSectionDividerOrIgnored(raw: Record<string, string>): boolean {
  const posl = (raw.posl || raw["šifra rj"] || raw["sifra rj"] || "").trim();
  const code = (raw.code || raw["šifra"] || raw.sifra || raw["ifra"] || "").trim();
  // Skip PDF/Excel RJ section headers (e.g. "RJ: 003 HALA,,,,,,,,,,") or ignored row 091-410-0049
  if (/^RJ\s*:/i.test(posl) && !code) return true;
  if (code === "091-410-0049") return true;
  return false;
}

function normalize(raw: Record<string, string>): Row | null {
  const code = (raw.code || raw["šifra"] || raw.sifra || raw["ifra"] || "").trim();
  const name = (raw.name || raw.naziv || raw["naziv opreme"] || raw.nazivos || "").trim();
  if (!code || !name || code === "091-410-0049") return null;

  const purchaseVal = parseNumeric(
    raw.purchase_value || raw.nabavna_vrednost || raw["nabavna vrednost"] || raw["nab. vredn."] || raw.vrednost
  );
  const writtenOffVal = parseNumeric(
    raw.written_off_value || raw.otpisna_vrednost || raw["otpisna vrednost"] || raw["otp. vredn."]
  );
  const cvParsed = parseNumeric(
    raw.current_value ||
      raw.trenutna_vrednost ||
      raw["trenutna vrednost"] ||
      raw["sadašnja vrednost"] ||
      raw["sadasnja vrednost"] ||
      raw["sadašnja vredn."] ||
      raw["sadanja vrednost"]
  );
  const currentVal = cvParsed !== null ? cvParsed : purchaseVal;
  const qtyParsed = parseNumeric(raw.quantity || raw.kolicina || raw["količina"]);
  const amortParsed = parseNumeric(
    raw.depreciation_rate || raw["stopa amort. (%)"] || raw["stopa amortizacije (%)"] || raw.stopa_amortizacije
  );

  const statusRaw = (raw.status || "").trim() as AssetStatus;
  const status = VALID_STATUSES.includes(statusRaw) ? statusRaw : null;

  const wuInfo = parseWorkUnitInfo(
    raw["šifra rj"] || raw["sifra rj"] || raw.posl || raw.work_unit_code,
    raw["radna jedinica"] || raw.rj || raw.work_unit || raw.work_unit_name
  );

  return {
    code,
    name,
    serial_number: (raw.serial_number || raw.serijski_broj || raw["serijski broj"] || raw.sn || "").trim() || null,
    description: (raw.description || raw.opis || "").trim() || null,
    barcode: (raw.barcode || raw.barkod || "").trim() || null,
    qr_code: (raw.qr_code || raw.qr || "").trim() || null,
    purchase_date: parseDateValue(
      raw.purchase_date || raw.datum_nabavke || raw["datum nabavke"] || raw["dat.aktiv."]
    ),
    purchase_value: purchaseVal,
    written_off_value: writtenOffVal,
    current_value: currentVal,
    depreciation_rate: amortParsed,
    quantity: qtyParsed,
    unit: (raw.unit || raw.jm || raw["jedinica mere"] || raw.jedinica || "").trim() || null,
    status,
    category_name: (raw.category || raw.kategorija || raw.category_name || "").trim() || null,
    location_name: (raw.location || raw.lokacija || raw.location_name || "").trim() || null,
    work_unit_code: wuInfo.code,
    work_unit_name: wuInfo.name,
  };
}

export function ImportAssetsDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onImported: () => void;
}) {
  const qc = useQueryClient();
  const [rows, setRows] = useState<Row[]>([]);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const reset = () => { setRows([]); setFileName(""); setErrors([]); };

  const onFile = async (file: File) => {
    reset();
    setFileName(file.name);
    try {
      const text = await file.text();
      const isXml = /\.xml$/i.test(file.name) || text.trim().startsWith("<");
      const raws = isXml ? parseXml(text) : parseCsv(text);
      const localErrors: string[] = [];
      const norm: Row[] = [];
      raws.forEach((r, i) => {
        if (isSectionDividerOrIgnored(r)) return;
        const n = normalize(r);
        if (!n) localErrors.push(`Red ${i + 2}: nedostaje šifra ili naziv`);
        else norm.push(n);
      });
      setRows(norm);
      setErrors(localErrors);
      if (!norm.length) toast.error("Nijedan validan red u fajlu");
      else toast.success(`Pronađeno ${norm.length} stavki za uvoz`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const onImport = async () => {
    if (!rows.length) return;
    setBusy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();

      // Resolve categories, locations, and work units
      const catNames = Array.from(new Set(rows.map((r) => r.category_name).filter((v): v is string => !!v)));
      const locNames = Array.from(new Set(rows.map((r) => r.location_name).filter((v): v is string => !!v)));
      const wuEntries = new Map<string, string>();
      for (const r of rows) {
        if (r.work_unit_code && !wuEntries.has(r.work_unit_code)) {
          wuEntries.set(r.work_unit_code, r.work_unit_name || `RJ ${r.work_unit_code}`);
        }
      }

      const [{ data: cats }, { data: locs }, { data: existingWus }] = await Promise.all([
        catNames.length
          ? supabase.from("categories").select("id,name").in("name", catNames)
          : Promise.resolve({ data: [] as { id: string; name: string }[] }),
        locNames.length
          ? supabase.from("locations").select("id,name").in("name", locNames)
          : Promise.resolve({ data: [] as { id: string; name: string }[] }),
        supabase.from("work_units").select("id,code,name"),
      ]);
      const catMap = new Map((cats ?? []).map((c) => [c.name.toLowerCase(), c.id]));
      const locMap = new Map((locs ?? []).map((l) => [l.name.toLowerCase(), l.id]));
      const wuByCode = new Map((existingWus ?? []).map((w) => [w.code.toUpperCase(), w.id]));
      const wuByName = new Map((existingWus ?? []).map((w) => [w.name.toLowerCase(), w.id]));

      // Auto-create missing categories
      const missingCats = catNames.filter((n) => !catMap.has(n.toLowerCase()));
      if (missingCats.length) {
        const { data: created, error } = await supabase
          .from("categories")
          .insert(missingCats.map((name) => ({ name })))
          .select("id,name");
        if (error) throw error;
        for (const c of created ?? []) catMap.set(c.name.toLowerCase(), c.id);
      }

      // Auto-create missing work units
      const missingWus = Array.from(wuEntries.entries()).filter(
        ([c]) => !wuByCode.has(c.toUpperCase())
      );
      if (missingWus.length) {
        const { data: createdWus, error } = await supabase
          .from("work_units")
          .insert(
            missingWus.map(([code, name]) => ({
              code,
              name,
              description: `RJ: ${code} ${name}`,
              sort_order: Number(code) || 0,
            }))
          )
          .select("id,code,name");
        if (error) throw error;
        for (const w of createdWus ?? []) {
          wuByCode.set(w.code.toUpperCase(), w.id);
          wuByName.set(w.name.toLowerCase(), w.id);
        }
      }

      const payload = rows.map((r) => {
        const item: Record<string, unknown> = {
          code: r.code,
          name: r.name,
          serial_number: r.serial_number,
          description: r.description,
          barcode: r.barcode,
          qr_code: r.qr_code || r.code,
          purchase_date: r.purchase_date,
          purchase_value: r.purchase_value,
          written_off_value: r.written_off_value,
          current_value: r.current_value,
          depreciation_rate: r.depreciation_rate,
          quantity: r.quantity ?? 1,
          unit: r.unit ?? "KOM",
          status: r.status ?? "available",
          created_by: user?.id ?? null,
        };

        const catId = r.category_name ? catMap.get(r.category_name.toLowerCase()) : null;
        if (catId) item.category_id = catId;

        const locId = r.location_name ? locMap.get(r.location_name.toLowerCase()) : null;
        if (locId) item.current_location_id = locId;

        const wuId = r.work_unit_code
          ? wuByCode.get(r.work_unit_code.toUpperCase())
          : r.work_unit_name
          ? wuByName.get(r.work_unit_name.toLowerCase())
          : null;
        if (wuId) item.work_unit_id = wuId;

        Object.keys(item).forEach((key) => {
          if (item[key] === null || item[key] === undefined) {
            delete item[key];
          }
        });

        return item;
      });

      // Insert in chunks of 200
      let inserted = 0;
      for (let i = 0; i < payload.length; i += 200) {
        const chunk = payload.slice(i, i + 200);
        const { error, count } = await supabase
          .from("assets")
          .insert(chunk as never[], { count: "exact" });
        if (error) throw error;
        inserted += count ?? chunk.length;
      }

      toast.success(`Uvezeno ${inserted} stavki`);
      qc.invalidateQueries({ queryKey: ["work-units"] });
      qc.invalidateQueries({ queryKey: ["work-units-admin"] });
      qc.invalidateQueries({ queryKey: ["work-units-asset-counts"] });
      onImported();
      onOpenChange(false);
      reset();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = () => {
    const sample = [
      "Rbr;Šifra RJ;Radna jedinica;Šifra;Naziv;Opis;JM;Dat.aktiv.;Količina;Nab. vredn.;Otp. vredn.;Sadašnja vredn.;Stopa amort. (%)",
      "1;003;RJ: 003 HALA;023-101-0001;REFLEKTORI HALA;na plafonu hale 35+14kom;PAK;2022-10-25;1;775000.00;775000.00;0.00;30",
      "1;005;RJ: 005 DIREKCIJA;126-104-0001;JAVLJAČ POŽARA;;KOM;2023-12-20;1;612646.04;76580.77;536065.27;15"
    ].join("\r\n");
    downloadCsv("sablon-oprema.csv", "\uFEFF" + sample);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) reset(); }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Uvoz opreme</DialogTitle>
          <DialogDescription>
            Učitaj CSV (separator <code>;</code> ili <code>,</code>) ili XML fajl. Radne jedinice (RJ) se automatski mapiraju i nepostojeće
            automatski kreiraju. Red <code>091-410-0049</code> se automatski preskače.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
              <FileDown className="mr-2 h-4 w-4" /> Preuzmi CSV šablon
            </Button>
          </div>

          <div className="space-y-2">
            <Label htmlFor="file">Fajl (.csv ili .xml)</Label>
            <Input
              id="file"
              type="file"
              accept=".csv,.xml,text/csv,application/xml,text/xml"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
              }}
            />
            {fileName && <p className="text-xs text-muted-foreground">Fajl: {fileName}</p>}
          </div>

          {errors.length > 0 && (
            <Card className="p-3 text-xs text-destructive max-h-32 overflow-auto">
              {errors.slice(0, 20).map((e, i) => <div key={i}>{e}</div>)}
              {errors.length > 20 && <div>… i još {errors.length - 20}</div>}
            </Card>
          )}

          {rows.length > 0 && (
            <Card className="overflow-hidden">
              <div className="px-3 py-2 text-sm font-medium border-b bg-muted/40">
                Pregled ({rows.length} {rows.length === 1 ? "stavka" : "stavki"})
              </div>
              <div className="max-h-64 overflow-auto text-xs">
                <table className="w-full">
                  <thead className="bg-muted/30 sticky top-0">
                    <tr>
                      <th className="text-left px-2 py-1">RJ</th>
                      <th className="text-left px-2 py-1">Šifra</th>
                      <th className="text-left px-2 py-1">Naziv</th>
                      <th className="text-left px-2 py-1">JM</th>
                      <th className="text-left px-2 py-1">Dat.aktiv.</th>
                      <th className="text-right px-2 py-1">Kol.</th>
                      <th className="text-right px-2 py-1">Nab. vredn.</th>
                      <th className="text-right px-2 py-1">Otp. vredn.</th>
                      <th className="text-right px-2 py-1">Sad. vredn.</th>
                      <th className="text-right px-2 py-1">Amort %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 50).map((r, i) => (
                      <tr key={i} className="border-t">
                        <td className="px-2 py-1 font-mono text-muted-foreground">{r.work_unit_code ?? "—"}</td>
                        <td className="px-2 py-1 font-mono">{r.code}</td>
                        <td className="px-2 py-1">{r.name}</td>
                        <td className="px-2 py-1 text-muted-foreground">{r.unit ?? "KOM"}</td>
                        <td className="px-2 py-1 text-muted-foreground font-mono">{r.purchase_date ?? "—"}</td>
                        <td className="px-2 py-1 text-right font-mono">{r.quantity ?? 1}</td>
                        <td className="px-2 py-1 text-right font-mono">{r.purchase_value?.toLocaleString("sr-RS", { minimumFractionDigits: 2 }) ?? "—"}</td>
                        <td className="px-2 py-1 text-right font-mono">{r.written_off_value?.toLocaleString("sr-RS", { minimumFractionDigits: 2 }) ?? "—"}</td>
                        <td className="px-2 py-1 text-right font-mono">{r.current_value?.toLocaleString("sr-RS", { minimumFractionDigits: 2 }) ?? "—"}</td>
                        <td className="px-2 py-1 text-right font-mono">{r.depreciation_rate != null ? `${r.depreciation_rate}%` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 50 && (
                  <div className="px-2 py-1 text-muted-foreground">… i još {rows.length - 50} redova</div>
                )}
              </div>
            </Card>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Otkaži</Button>
          <Button onClick={onImport} disabled={busy || !rows.length}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            Uvezi {rows.length ? `(${rows.length})` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
