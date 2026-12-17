import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { SignaturePad, type SignaturePadHandle } from "./SignaturePad";
import { ThermalReversDialog } from "./ThermalReversDialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  FileText,
  Search,
  ArrowLeft,
  ArrowRight,
  Check,
  X,
  Package,
  Camera,
  Keyboard,
  Minus,
  Plus,
  CheckCircle2,
  Printer,
  FileDown,
  AlertTriangle,
  Building2,
  User,
} from "lucide-react";
import { generateReversPdf, downloadBlob, type ReversData } from "@/lib/revers-pdf";
import { ASSET_STATUS_LABEL } from "@/components/common/StatusBadge";
import { CameraScanner, type ScanResult } from "@/components/scanner/CameraScanner";
import { useAuth } from "@/features/auth/use-auth";
import { useCompanySettings } from "@/features/company/use-company-settings";
import {
  buildThermalReceiptData,
  generateReversCode,
  getOpenCheckoutQtyMap,
  syncAssetStatusAfterCheckout,
} from "@/lib/checkout-helpers";
import type { ThermalReceiptData } from "@/lib/thermal";
import { playScanError, playScanSuccess } from "@/lib/sound";

export type PrefillCheckoutAsset = {
  id: string;
  code: string;
  name: string;
  serial_number?: string | null;
  status?: string;
  quantity?: number;
  unit?: string | null;
};

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  prefillEventId?: string;
  prefillAssets?: PrefillCheckoutAsset[];
  initialStep?: 0 | 1;
  onDone?: () => void;
};

type PickedEntry = {
  id: string;
  code: string;
  name: string;
  serial_number: string | null;
  status: string;
  totalQty: number;
  maxQty: number;
  issueQty: number;
  unit: string;
};

type AvailableAssetItem = {
  id: string;
  code: string;
  name: string;
  serial_number: string | null;
  status: string;
  quantity: number;
  unit: string | null;
  availableQty: number;
  reservedNote: string | null;
};

type CompletedRevers = {
  reversCode: string;
  pdfData: ReversData;
  thermalData: ThermalReceiptData;
  qrUrl: string;
  itemCount: number;
  totalUnits: number;
};

const STEPS = ["Oprema", "Primalac i rok", "Potpis i revers"] as const;

function defaultReturnInput(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(1, days || 1));
  d.setMinutes(0, 0, 0);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
}

function toLocalDatetimeInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
}

async function uploadSignature(blob: Blob, groupFolder: string) {
  const path = `${groupFolder}/out-${Date.now()}.png`;
  const { error } = await supabase.storage
    .from("signatures")
    .upload(path, blob, { contentType: "image/png", upsert: true });
  if (error) throw error;
  return path;
}

export function CheckoutWizard({
  open,
  onOpenChange,
  prefillEventId,
  prefillAssets,
  initialStep = 0,
  onDone,
}: Props) {
  const qc = useQueryClient();
  const { user, profile } = useAuth();
  const { settings: companySettings } = useCompanySettings();
  const sigRef = useRef<SignaturePadHandle>(null);

  const [step, setStep] = useState<number>(initialStep);
  const [busy, setBusy] = useState(false);

  // Step 0: Oprema
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Map<string, PickedEntry>>(new Map());
  const [scanMode, setScanMode] = useState(false);
  const [lastScannedLabel, setLastScannedLabel] = useState<string | null>(null);

  // Step 1: Primalac (Klijent / Lice / Opcioni dogadjaj / Rok)
  const [clientId, setClientId] = useState<string>("none");
  const [newClientName, setNewClientName] = useState("");
  const [recipient, setRecipient] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [eventId, setEventId] = useState<string>("none");
  const [newEventName, setNewEventName] = useState("");
  const [newEventStart, setNewEventStart] = useState("");
  const [newEventEnd, setNewEventEnd] = useState("");
  const [expected, setExpected] = useState("");
  const [conditionOut, setConditionOut] = useState("Ispravno");
  const [notes, setNotes] = useState("");

  // Step 3 (Done): Completed Revers Screen
  const [completed, setCompleted] = useState<CompletedRevers | null>(null);
  const [thermalOpen, setThermalOpen] = useState(false);

  // Initialize / reset state when modal opens/closes
  useEffect(() => {
    if (!open) {
      setStep(0);
      setSearch("");
      setPicked(new Map());
      setScanMode(false);
      setLastScannedLabel(null);
      setClientId("none");
      setNewClientName("");
      setRecipient("");
      setRecipientPhone("");
      setEventId("none");
      setNewEventName("");
      setNewEventStart("");
      setNewEventEnd("");
      setExpected("");
      setConditionOut("Ispravno");
      setNotes("");
      setCompleted(null);
      setThermalOpen(false);
      return;
    }

    setStep(prefillAssets && prefillAssets.length > 0 ? initialStep : 0);
    setExpected(defaultReturnInput(companySettings.default_return_days));
    if (prefillEventId) {
      setEventId(prefillEventId);
    }

    if (prefillAssets && prefillAssets.length > 0) {
      const ids = prefillAssets.map((a) => a.id);
      Promise.all([
        supabase.from("assets").select("id,code,name,serial_number,status,quantity,unit").in("id", ids),
        getOpenCheckoutQtyMap(ids),
      ]).then(([{ data: dbAssets }, openMap]) => {
        const dbMap = new Map((dbAssets ?? []).map((a) => [a.id, a]));
        const next = new Map<string, PickedEntry>();
        for (const pa of prefillAssets) {
          const db = dbMap.get(pa.id);
          const totalQty = db?.quantity ?? pa.quantity ?? 1;
          const openOut = openMap.get(pa.id) ?? 0;
          const maxQty = Math.max(1, totalQty - openOut);
          const desiredQty = Math.max(1, Math.min(maxQty, pa.quantity ?? 1));
          next.set(pa.id, {
            id: pa.id,
            code: db?.code ?? pa.code,
            name: db?.name ?? pa.name,
            serial_number: db?.serial_number ?? pa.serial_number ?? null,
            status: db?.status ?? pa.status ?? "available",
            totalQty,
            maxQty,
            issueQty: desiredQty,
            unit: db?.unit ?? pa.unit ?? "kom",
          });
        }
        setPicked(next);
      });
    }
  }, [open, prefillEventId, prefillAssets, initialStep, companySettings.default_return_days]);

  const { data: events } = useQuery({
    queryKey: ["events-active-wizard"],
    queryFn: async () =>
      (
        await supabase
          .from("events")
          .select("id,name,start_at,end_at,status,client_id")
          .in("status", ["confirmed", "in_progress", "draft"])
          .order("start_at", { ascending: true })
          .limit(50)
      ).data ?? [],
    enabled: open,
  });

  const { data: clients } = useQuery({
    queryKey: ["clients-wizard"],
    queryFn: async () =>
      (await supabase.from("clients").select("id,name,contact,phone").order("name")).data ?? [],
    enabled: open,
  });

  const clientContacts = useMemo(() => {
    if (clientId === "new" || clientId === "none") return [];
    const client = clients?.find((c) => c.id === clientId);
    if (!client) return [];

    let parsed: { name: string; phone: string }[] = [];
    if (client.contact) {
      if (client.contact.trim().startsWith("[")) {
        try {
          parsed = JSON.parse(client.contact);
        } catch {
          // ignore invalid JSON
        }
      } else {
        parsed = [{ name: client.contact, phone: client.phone || "" }];
      }
    }
    return parsed;
  }, [clientId, clients]);

  // Auto-sync client and return date when an existing event is selected
  useEffect(() => {
    if (eventId && eventId !== "none" && eventId !== "new") {
      const ev = events?.find((e) => e.id === eventId);
      if (ev) {
        if (ev.client_id && clientId === "none") {
          setClientId(ev.client_id);
        }
        if (ev.end_at) {
          setExpected(toLocalDatetimeInput(ev.end_at));
        }
      }
    }
  }, [eventId, events, clientId]);

  const { data: availableAssets, isLoading: loadingAssets } = useQuery({
    queryKey: ["assets-available-wizard", search, open],
    queryFn: async (): Promise<AvailableAssetItem[]> => {
      let q = supabase
        .from("assets")
        .select("id,code,name,serial_number,status,quantity,unit")
        .in("status", ["available", "reserved", "returned"])
        .order("name", { ascending: true })
        .limit(60);

      const term = search.trim();
      if (term) {
        q = q.or(
          `name.ilike.%${term}%,code.ilike.%${term}%,serial_number.ilike.%${term}%,barcode.ilike.%${term}%`
        );
      }

      const { data: rows } = await q;
      const list = rows ?? [];
      if (list.length === 0) return [];

      const ids = list.map((r) => r.id);
      const [openMap, { data: resRows }] = await Promise.all([
        getOpenCheckoutQtyMap(ids),
        supabase
          .from("event_assets")
          .select("asset_id, events:event_id(name)")
          .in("asset_id", ids)
          .eq("status", "reserved"),
      ]);

      const reservedMap = new Map<string, string[]>();
      for (const rr of resRows ?? []) {
        const evName = (rr as unknown as { events?: { name?: string } | null }).events?.name;
        if (evName) {
          const arr = reservedMap.get(rr.asset_id) ?? [];
          if (!arr.includes(evName)) arr.push(evName);
          reservedMap.set(rr.asset_id, arr);
        }
      }

      return list.map((r) => {
        const totalQty = r.quantity ?? 1;
        const outQty = openMap.get(r.id) ?? 0;
        const availableQty = Math.max(0, totalQty - outQty);
        const resNames = reservedMap.get(r.id);
        return {
          ...r,
          availableQty,
          reservedNote: resNames && resNames.length > 0 ? resNames.join(", ") : null,
        };
      });
    },
    enabled: open && step === 0 && !scanMode && !completed,
  });

  const togglePick = (a: AvailableAssetItem) => {
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(a.id)) {
        next.delete(a.id);
      } else {
        if (a.availableQty <= 0) {
          toast.error(`Nema raspoložive količine za "${a.name}".`);
          return prev;
        }
        next.set(a.id, {
          id: a.id,
          code: a.code,
          name: a.name,
          serial_number: a.serial_number,
          status: a.status,
          totalQty: a.quantity ?? 1,
          maxQty: a.availableQty,
          issueQty: 1,
          unit: a.unit || "kom",
        });
      }
      return next;
    });
  };

  const updateItemQty = (id: string, qty: number) => {
    setPicked((prev) => {
      const entry = prev.get(id);
      if (!entry) return prev;
      const clamped = Math.max(1, Math.min(entry.maxQty, qty));
      const next = new Map(prev);
      next.set(id, { ...entry, issueQty: clamped });
      return next;
    });
  };

  const removePicked = (id: string) => {
    setPicked((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  };

  const handleScan = async (r: ScanResult) => {
    const code = r.code.trim();
    if (!code) return;

    // If already picked, increment quantity if multi-unit stock remains
    for (const entry of picked.values()) {
      if (entry.code === code || entry.serial_number === code) {
        if (entry.maxQty > entry.issueQty) {
          updateItemQty(entry.id, entry.issueQty + 1);
          playScanSuccess();
          setLastScannedLabel(`${entry.name} (${entry.issueQty + 1}/${entry.maxQty} ${entry.unit})`);
          toast.success(`${entry.name}: ${entry.issueQty + 1} / ${entry.maxQty} ${entry.unit}`);
        } else {
          setLastScannedLabel(`Već na listi: ${entry.name}`);
          toast.info(`Oprema je već na listi (${entry.issueQty}/${entry.maxQty} ${entry.unit})`);
        }
        return;
      }
    }

    const { data, error } = await supabase
      .from("assets")
      .select("id,code,name,serial_number,status,quantity,unit")
      .in("status", ["available", "reserved", "returned"])
      .or(`code.eq.${code},qr_code.eq.${code},barcode.eq.${code},serial_number.eq.${code}`)
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      playScanError();
      toast.error(`Nepoznata ili nedostupna oprema: ${code}`);
      return;
    }

    const openMap = await getOpenCheckoutQtyMap([data.id]);
    const totalQty = data.quantity ?? 1;
    const availQty = Math.max(0, totalQty - (openMap.get(data.id) ?? 0));
    if (availQty <= 0) {
      playScanError();
      toast.error(`Sva količina artikla "${data.name}" je trenutno zadužena.`);
      return;
    }

    setPicked((prev) => {
      const next = new Map(prev);
      next.set(data.id, {
        id: data.id,
        code: data.code,
        name: data.name,
        serial_number: data.serial_number,
        status: data.status,
        totalQty,
        maxQty: availQty,
        issueQty: 1,
        unit: data.unit || "kom",
      });
      return next;
    });
    playScanSuccess();
    setLastScannedLabel(`+1 ${data.name}`);
    toast.success(`Dodato: ${data.name}`);
  };

  const totalPickedUnits = useMemo(
    () => Array.from(picked.values()).reduce((sum, item) => sum + item.issueQty, 0),
    [picked]
  );

  const canNext = useMemo(() => {
    if (step === 0) return picked.size > 0;
    if (step === 1) {
      if (clientId === "new" && !newClientName.trim()) return false;
      if (eventId === "new" && (!newEventName.trim() || !newEventStart || !newEventEnd)) return false;
      return recipient.trim().length > 1;
    }
    return true;
  }, [step, picked.size, clientId, newClientName, eventId, newEventName, newEventStart, newEventEnd, recipient]);

  const finalize = async () => {
    if (sigRef.current?.isEmpty()) {
      toast.error("Potpis primaoca je obavezan.");
      return;
    }
    const blob = await sigRef.current!.toBlob();
    if (!blob) {
      toast.error("Greška pri čuvanju potpisa.");
      return;
    }

    setBusy(true);
    try {
      // 1. Resolve Client
      let finalClientId: string | null = clientId === "none" ? null : clientId;
      let finalClientName: string | null =
        clientId === "new"
          ? newClientName.trim()
          : clients?.find((c) => c.id === clientId)?.name || null;

      if (clientId === "new") {
        const contactJson = recipient.trim()
          ? JSON.stringify([{ name: recipient.trim(), phone: recipientPhone.trim() }])
          : null;
        const { data: newC, error: errC } = await supabase
          .from("clients")
          .insert({
            name: newClientName.trim(),
            contact: contactJson,
            phone: recipientPhone.trim() || null,
          })
          .select()
          .single();
        if (errC) throw new Error("Greška pri kreiranju klijenta: " + errC.message);
        finalClientId = newC.id;
      } else if (finalClientId) {
        const { data: extClient } = await supabase
          .from("clients")
          .select("contact, phone")
          .eq("id", finalClientId)
          .single();
        if (extClient && recipient.trim()) {
          let parsedContacts: { name: string; phone: string }[] = [];
          const contactStr = extClient.contact;
          if (contactStr) {
            if (contactStr.trim().startsWith("[")) {
              try {
                parsedContacts = JSON.parse(contactStr);
              } catch {
                // ignore invalid JSON
              }
            } else {
              parsedContacts = [{ name: contactStr, phone: extClient.phone || "" }];
            }
          }
          if (!parsedContacts.some((c) => c.name.toLowerCase() === recipient.trim().toLowerCase())) {
            parsedContacts.push({ name: recipient.trim(), phone: recipientPhone.trim() });
            await supabase
              .from("clients")
              .update({ contact: JSON.stringify(parsedContacts) })
              .eq("id", finalClientId);
          }
        }
      }

      // 2. Resolve Optional Event
      let finalEventId: string | null = eventId === "none" ? null : eventId;
      let finalEventName: string | null =
        events?.find((e) => e.id === eventId)?.name || null;

      if (eventId === "new") {
        const { data: newE, error: errE } = await supabase
          .from("events")
          .insert({
            name: newEventName.trim(),
            start_at: new Date(newEventStart).toISOString(),
            end_at: new Date(newEventEnd).toISOString(),
            client_id: finalClientId,
            status: "confirmed",
          })
          .select()
          .single();
        if (errE) throw new Error("Greška pri kreiranju događaja: " + errE.message);
        finalEventId = newE.id;
        finalEventName = newE.name;
      }

      // 3. Create canonical revers_code and shared signature
      const commonCheckedOutAt = new Date().toISOString();
      const reversCode = generateReversCode(companySettings.revers_prefix || "REV");
      const groupSlug = reversCode.toLowerCase().replace(/[^a-z0-9]/g, "");
      const sigPath = await uploadSignature(blob, `group-${groupSlug}`);

      const items = Array.from(picked.values());
      const expectedIso = expected ? new Date(expected).toISOString() : null;

      for (const item of items) {
        const { error } = await supabase.from("checkouts").insert({
          asset_id: item.id,
          event_id: finalEventId,
          client_id: finalClientId,
          checked_out_to_name: recipient.trim(),
          recipient_phone: recipientPhone.trim() || null,
          checked_out_by: user?.id ?? null,
          checked_out_at: commonCheckedOutAt,
          expected_return_at: expectedIso,
          condition_out: conditionOut.trim() || "Ispravno",
          notes: notes.trim() || null,
          signature_path: sigPath,
          revers_code: reversCode,
          quantity: item.issueQty,
        });
        if (error) throw error;

        await syncAssetStatusAfterCheckout(item.id, item.totalQty, finalEventId);

        if (finalEventId) {
          await supabase
            .from("event_assets")
            .update({ status: "picked" })
            .eq("event_id", finalEventId)
            .eq("asset_id", item.id);
        }
      }

      const issuedByName = profile?.full_name || user?.email || null;
      const pdfData: ReversData = {
        checkoutId: reversCode,
        assets: items.map((i) => ({
          code: i.code,
          name: i.name,
          serial_number: i.serial_number,
          quantity: i.issueQty,
          unit: i.unit,
        })),
        event: finalEventName ? { name: finalEventName } : null,
        client: finalClientName ? { name: finalClientName } : null,
        checkedOutToName: recipient.trim(),
        recipientPhone: recipientPhone.trim() || null,
        checkedOutAt: commonCheckedOutAt,
        expectedReturnAt: expectedIso,
        conditionOut: conditionOut.trim() || "Ispravno",
        notes: notes.trim() || null,
        signatureOutPath: sigPath,
        issuedByName,
      };

      let signatureDataUrl: string | null = null;
      try {
        const { data: signed } = await supabase.storage
          .from("signatures")
          .createSignedUrl(sigPath, 3600);
        if (signed?.signedUrl) signatureDataUrl = signed.signedUrl;
      } catch {
        // ignore
      }

      const thermalData = buildThermalReceiptData({
        reversCode,
        eventName: finalEventName,
        clientName: finalClientName,
        checkedOutTo: recipient.trim(),
        checkedOutAt: commonCheckedOutAt,
        expectedReturnAt: expectedIso,
        conditionOut: conditionOut.trim() || "Ispravno",
        notes: notes.trim() || null,
        signatureDataUrl,
        items: items.map((i) => ({
          code: i.code,
          name: i.name,
          serialNumber: i.serial_number,
          quantity: i.issueQty,
          unit: i.unit,
        })),
      });

      const qrUrl = await QRCode.toDataURL(reversCode, {
        margin: 1,
        width: 140,
        color: { dark: "#0f172a", light: "#ffffff" },
      });

      setCompleted({
        reversCode,
        pdfData,
        thermalData,
        qrUrl,
        itemCount: items.length,
        totalUnits: items.reduce((s, i) => s + i.issueQty, 0),
      });

      toast.success(`Kreiran revers ${reversCode} (${items.length} stavki)`);
      qc.invalidateQueries({ queryKey: ["checkouts"] });
      qc.invalidateQueries({ queryKey: ["assets"] });
      qc.invalidateQueries({ queryKey: ["events"] });
      qc.invalidateQueries({ queryKey: ["clients"] });
      qc.invalidateQueries({ queryKey: ["open-checkouts"] });
      onDone?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!completed) return;
    try {
      const pdf = await generateReversPdf(completed.pdfData);
      downloadBlob(
        pdf,
        `${completed.reversCode}-${recipient.trim().replace(/\s+/g, "-") || "revers"}.pdf`
      );
    } catch (e) {
      toast.error("Greška pri generisanju PDF-a: " + (e as Error).message);
    }
  };

  const handleStartAnother = () => {
    setCompleted(null);
    setStep(0);
    setPicked(new Map());
    setSearch("");
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[96vw] sm:w-full max-w-2xl max-sm:h-[94dvh] max-h-[94dvh] flex flex-col p-0 gap-0 overflow-hidden">
          {completed ? (
            /* COMPLETED REVERS SCREEN */
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
              <DialogHeader className="text-center items-center">
                <div className="w-12 h-12 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center mb-2">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <DialogTitle className="text-xl font-bold">
                  Revers je uspešno kreiran
                </DialogTitle>
                <DialogDescription>
                  Zaduženo {completed.itemCount}{" "}
                  {completed.itemCount === 1 ? "stavka" : "stavki"} ({completed.totalUnits} kom) na{" "}
                  <span className="font-semibold text-foreground">{recipient}</span>.
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-xl border bg-muted/30">
                <img
                  src={completed.qrUrl}
                  alt={completed.reversCode}
                  className="w-24 h-24 rounded-lg border bg-white p-1 shrink-0"
                />
                <div className="space-y-1.5 text-center sm:text-left flex-1 min-w-0">
                  <Badge className="font-mono text-xs bg-primary/15 text-primary border-primary/30">
                    {completed.reversCode}
                  </Badge>
                  <div className="text-sm font-semibold truncate">
                    {completed.pdfData.client?.name || completed.pdfData.checkedOutToName}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Skenirajte ovaj QR kod pri povratu za instant razduživanje celog reversa.
                  </div>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <Button onClick={handleDownloadPdf} className="min-h-12 font-semibold">
                  <FileDown className="mr-2 h-4 w-4" /> Preuzmi PDF Revers
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setThermalOpen(true)}
                  className="min-h-12 font-semibold border-amber-500/40 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10"
                >
                  <Printer className="mr-2 h-4 w-4 text-amber-500" /> Termalni Revers
                </Button>
              </div>

              <DialogFooter className="border-t pt-4 flex-row justify-between gap-2 pb-[env(safe-area-inset-bottom,0px)]">
                <Button variant="ghost" className="min-h-11" onClick={handleStartAnother}>
                  Novo izdavanje
                </Button>
                <Button variant="secondary" className="min-h-11 px-6" onClick={() => onOpenChange(false)}>
                  Zatvori
                </Button>
              </DialogFooter>
            </div>
          ) : (
            /* 3-STEP WIZARD */
            <>
              <div className="px-4 sm:px-6 pt-4 pb-3 border-b shrink-0 space-y-3 bg-background">
                <DialogHeader className="text-left pr-8">
                  <DialogTitle className="text-base sm:text-lg">Izdavanje opreme</DialogTitle>
                  <DialogDescription className="text-xs sm:text-sm">
                    Korak {step + 1} od {STEPS.length} · {STEPS[step]}
                  </DialogDescription>
                </DialogHeader>

                {/* Stepper */}
                <div className="flex items-center gap-1.5 sm:gap-2">
                  {STEPS.map((s, i) => (
                    <div key={s} className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
                      <div
                        className={`h-7 w-7 rounded-full grid place-items-center text-xs font-semibold shrink-0 ${
                          i < step
                            ? "bg-primary text-primary-foreground"
                            : i === step
                              ? "bg-primary/20 text-primary border border-primary"
                              : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {i < step ? <Check className="h-4 w-4" /> : i + 1}
                      </div>
                      <span
                        className={`text-xs truncate ${
                          i === step ? "font-semibold text-foreground" : "text-muted-foreground hidden sm:inline"
                        }`}
                      >
                        {s}
                      </span>
                      {i < STEPS.length - 1 && <div className="flex-1 h-px bg-border min-w-2" />}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 py-3">
              {/* STEP 0: IZBOR / SKENIRANJE OPREME */}
              {step === 0 && (
                <div className="grid gap-3">
                  <div className="grid grid-cols-2 bg-muted p-1 rounded-xl gap-1">
                    <button
                      type="button"
                      className={`min-h-11 sm:min-h-9 flex items-center justify-center gap-2 py-1.5 px-2 text-sm font-medium rounded-lg transition-colors ${
                        !scanMode
                          ? "bg-background shadow-xs text-foreground"
                          : "text-muted-foreground hover:bg-background/50"
                      }`}
                      onClick={() => setScanMode(false)}
                    >
                      <Keyboard className="h-4 w-4" /> Pretraga
                    </button>
                    <button
                      type="button"
                      className={`min-h-11 sm:min-h-9 flex items-center justify-center gap-2 py-1.5 px-2 text-sm font-medium rounded-lg transition-colors ${
                        scanMode
                          ? "bg-background shadow-xs text-foreground"
                          : "text-muted-foreground hover:bg-background/50"
                      }`}
                      onClick={() => setScanMode(true)}
                    >
                      <Camera className="h-4 w-4" /> QR Skener
                    </button>
                  </div>

                  {scanMode ? (
                    <div className="rounded-xl overflow-hidden">
                      <CameraScanner
                        onScan={handleScan}
                        compact
                        autoStart
                        lastScannedLabel={lastScannedLabel}
                      />
                    </div>
                  ) : (
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        type="search"
                        enterKeyHint="search"
                        placeholder="Pretraži opremu po nazivu, šifri, barkodu ili S/N…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="pl-9 pr-9 min-h-11 sm:min-h-9 text-base sm:text-sm"
                      />
                      {search && (
                        <button
                          type="button"
                          aria-label="Obriši pretragu"
                          onClick={() => setSearch("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 grid place-items-center text-muted-foreground hover:text-foreground"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  )}

                  {/* Selected Equipment List with Touch-Friendly Quantity Steppers */}
                  {picked.size > 0 && (
                    <div className="rounded-xl border bg-muted/20 p-2.5 space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground px-1">
                        <span>
                          Izabrano za izdavanje ({picked.size}{" "}
                          {picked.size === 1 ? "stavka" : "stavki"} · {totalPickedUnits} kom)
                        </span>
                      </div>
                      <div className="divide-y max-h-52 overflow-y-auto rounded-lg border bg-background">
                        {Array.from(picked.values()).map((entry) => (
                          <div
                            key={entry.id}
                            className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-2.5 px-3 text-sm"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-medium truncate">{entry.name}</div>
                              <div className="text-[11px] text-muted-foreground font-mono truncate">
                                {entry.code}
                                {entry.serial_number && ` · S/N: ${entry.serial_number}`}
                                {entry.maxQty > 1 &&
                                  ` · Raspoloživo: ${entry.maxQty} ${entry.unit}`}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {entry.maxQty > 1 && (
                                <div className="flex items-center gap-1">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    aria-label="Smanji količinu"
                                    className="h-10 w-10 sm:h-8 sm:w-8"
                                    onClick={() => updateItemQty(entry.id, entry.issueQty - 1)}
                                    disabled={entry.issueQty <= 1}
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </Button>
                                  <Input
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    max={entry.maxQty}
                                    value={entry.issueQty}
                                    onChange={(e) =>
                                      updateItemQty(entry.id, parseInt(e.target.value, 10) || 1)
                                    }
                                    className="h-10 sm:h-8 w-14 text-center px-1 text-base sm:text-xs font-mono"
                                  />
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    aria-label="Povećaj količinu"
                                    className="h-10 w-10 sm:h-8 sm:w-8"
                                    onClick={() => updateItemQty(entry.id, entry.issueQty + 1)}
                                    disabled={entry.issueQty >= entry.maxQty}
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              )}

                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-10 w-10 sm:h-8 sm:w-8 text-muted-foreground hover:text-destructive shrink-0"
                                onClick={() => removePicked(entry.id)}
                                aria-label="Ukloni"
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Catalog Picker List */}
                  {!scanMode && (
                    <div className="border rounded-xl max-h-64 sm:max-h-60 overflow-y-auto divide-y">
                      {loadingAssets ? (
                        <div className="p-6 text-center text-sm text-muted-foreground">
                          <Loader2 className="h-5 w-5 animate-spin mx-auto mb-2" />
                          Učitavam dostupnu opremu…
                        </div>
                      ) : (availableAssets ?? []).length === 0 ? (
                        <div className="p-6 text-center text-sm text-muted-foreground">
                          <Package className="h-6 w-6 mx-auto mb-2 opacity-50" />
                          {search ? "Nema rezultata za pretragu" : "Nema raspoložive opreme"}
                        </div>
                      ) : (
                        (availableAssets ?? []).map((a) => {
                          const isSel = picked.has(a.id);
                          const disabled = a.availableQty <= 0 && !isSel;
                          return (
                            <label
                              key={a.id}
                              className={`flex items-center gap-3 p-3 min-h-12 transition-colors ${
                                disabled
                                  ? "opacity-50 cursor-not-allowed bg-muted/20"
                                  : "cursor-pointer hover:bg-accent/40 active:bg-accent/60"
                              } ${isSel ? "bg-accent/30" : ""}`}
                            >
                              <Checkbox
                                checked={isSel}
                                disabled={disabled}
                                onCheckedChange={() => togglePick(a)}
                                className="h-5 w-5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-medium truncate flex items-center gap-2">
                                  <span>{a.name}</span>
                                  {a.reservedNote && (
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] border-amber-500/40 text-amber-600 dark:text-amber-400 gap-1"
                                      title={`Rezervisano za: ${a.reservedNote}`}
                                    >
                                      <AlertTriangle className="h-2.5 w-2.5" /> Rezervisano
                                    </Badge>
                                  )}
                                </div>
                                <div className="text-xs text-muted-foreground truncate">
                                  {a.code}
                                  {a.serial_number && ` · S/N: ${a.serial_number}`}
                                  {(a.quantity ?? 1) > 1 &&
                                    ` · Raspoloživo: ${a.availableQty}/${a.quantity} ${a.unit || "kom"}`}
                                </div>
                              </div>
                              <Badge variant="outline" className="text-[10px] shrink-0">
                                {ASSET_STATUS_LABEL[a.status as keyof typeof ASSET_STATUS_LABEL] ??
                                  a.status}
                              </Badge>
                            </label>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 1: PRIMALAC (FIRMA / LICE) I ROK */}
              {step === 1 && (
                <div className="grid gap-4">
                  {/* Firma / Klijent */}
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                      Firma / Klijent (opciono)
                    </Label>
                    <Select value={clientId} onValueChange={setClientId}>
                      <SelectTrigger className="min-h-11 sm:min-h-9 text-base sm:text-sm">
                        <SelectValue placeholder="Izaberite firmu ili interno zaduženje" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">— Interno / Bez firme —</SelectItem>
                        <SelectItem value="new" className="font-semibold text-primary">
                          + Dodaj novu firmu / klijenta
                        </SelectItem>
                        {clients?.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {clientId === "new" && (
                    <div className="rounded-lg border p-3.5 bg-muted/30 space-y-2">
                      <Label className="text-xs">Naziv nove firme / klijenta *</Label>
                      <Input
                        value={newClientName}
                        onChange={(e) => setNewClientName(e.target.value)}
                        placeholder="npr. Studio Produkcija d.o.o."
                        className="min-h-11 sm:min-h-9 text-base sm:text-sm"
                        autoFocus
                      />
                    </div>
                  )}

                  {/* Lice koje preuzima + telefon */}
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 text-muted-foreground" />
                        Lice koje preuzima *
                      </Label>
                      {clientContacts.length > 0 && (
                        <datalist id="wizard-client-contacts">
                          {clientContacts.map((c) => (
                            <option key={c.name} value={c.name} />
                          ))}
                        </datalist>
                      )}
                      <Input
                        list={clientContacts.length > 0 ? "wizard-client-contacts" : undefined}
                        value={recipient}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRecipient(val);
                          const match = clientContacts.find(
                            (c) => c.name.toLowerCase() === val.toLowerCase()
                          );
                          if (match?.phone) setRecipientPhone(match.phone);
                        }}
                        placeholder="Ime i prezime"
                        autoComplete="name"
                        className="min-h-11 sm:min-h-9 text-base sm:text-sm"
                      />
                      {clientContacts.length > 0 && (
                        <p className="text-[11px] text-muted-foreground">
                          Izaberite kontakt iz liste ili upišite novo lice
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <Label>Telefon preuzimaoca</Label>
                      <Input
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        value={recipientPhone}
                        onChange={(e) => setRecipientPhone(e.target.value)}
                        placeholder="npr. 064/123-4567"
                        className="min-h-11 sm:min-h-9 text-base sm:text-sm"
                      />
                    </div>
                  </div>

                  {/* Opcioni dogadjaj + Ocekivani povrat */}
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Događaj (opciono)</Label>
                      <Select value={eventId} onValueChange={setEventId}>
                        <SelectTrigger className="min-h-11 sm:min-h-9 text-base sm:text-sm">
                          <SelectValue placeholder="Bez događaja" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">— Bez događaja —</SelectItem>
                          <SelectItem value="new" className="font-semibold text-primary">
                            + Kreiraj novi događaj
                          </SelectItem>
                          {events?.map((e) => (
                            <SelectItem key={e.id} value={e.id}>
                              {e.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Očekivani povrat</Label>
                      <Input
                        type="datetime-local"
                        value={expected}
                        onChange={(e) => setExpected(e.target.value)}
                        className="min-h-11 sm:min-h-9 text-base sm:text-sm"
                      />
                    </div>
                  </div>

                  {eventId === "new" && (
                    <div className="rounded-lg border p-3.5 bg-muted/30 space-y-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs">Naziv novog događaja *</Label>
                        <Input
                          value={newEventName}
                          onChange={(e) => setNewEventName(e.target.value)}
                          className="min-h-11 sm:min-h-9 text-base sm:text-sm"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label className="text-xs">Početak *</Label>
                          <Input
                            type="datetime-local"
                            value={newEventStart}
                            onChange={(e) => setNewEventStart(e.target.value)}
                            className="min-h-11 sm:min-h-9 text-base sm:text-sm"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs">Kraj *</Label>
                          <Input
                            type="datetime-local"
                            value={newEventEnd}
                            onChange={(e) => setNewEventEnd(e.target.value)}
                            className="min-h-11 sm:min-h-9 text-base sm:text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Stanje pri izdavanju</Label>
                      <Input
                        value={conditionOut}
                        onChange={(e) => setConditionOut(e.target.value)}
                        className="min-h-11 sm:min-h-9 text-base sm:text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Napomena</Label>
                      <Textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Dodatna napomena…"
                        className="text-base sm:text-sm"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: PREGLED I POTPIS */}
              {step === 2 && (
                <div className="grid gap-3">
                  <div className="rounded-lg border bg-muted/30 p-3.5 text-sm space-y-1.5">
                    {(clientId !== "none" || newClientName) && (
                      <div>
                        <span className="text-muted-foreground">Firma / Klijent: </span>
                        <span className="font-semibold">
                          {clientId === "new"
                            ? newClientName
                            : clients?.find((c) => c.id === clientId)?.name}
                        </span>
                      </div>
                    )}
                    <div>
                      <span className="text-muted-foreground">Preuzima: </span>
                      <span className="font-semibold">
                        {recipient}
                        {recipientPhone ? ` (${recipientPhone})` : ""}
                      </span>
                    </div>
                    {eventId !== "none" && (
                      <div>
                        <span className="text-muted-foreground">Događaj: </span>
                        <span>
                          {eventId === "new"
                            ? newEventName
                            : events?.find((e) => e.id === eventId)?.name}
                        </span>
                      </div>
                    )}
                    <div className="pt-1 border-t mt-1.5">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Oprema ({picked.size} {picked.size === 1 ? "stavka" : "stavki"} ·{" "}
                        {totalPickedUnits} kom):
                      </span>
                      <ul className="mt-1 space-y-0.5 text-xs max-h-28 overflow-y-auto">
                        {Array.from(picked.values()).map((it) => (
                          <li key={it.id} className="flex justify-between gap-2">
                            <span className="truncate">
                              • {it.name}{" "}
                              <span className="font-mono text-muted-foreground">[{it.code}]</span>
                            </span>
                            <span className="font-mono font-semibold shrink-0">
                              {it.issueQty} {it.unit}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <SignaturePad ref={sigRef} height={150} label="Potpis primaoca *" />
                </div>
              )}
              </div>

              <DialogFooter className="flex-row justify-between gap-2 border-t bg-background/95 backdrop-blur px-4 sm:px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 sm:min-h-9 px-4"
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                  disabled={step === 0 || busy}
                >
                  <ArrowLeft className="mr-2 h-4 w-4" /> Nazad
                </Button>
                {step < STEPS.length - 1 ? (
                  <Button
                    type="button"
                    className="min-h-11 sm:min-h-9 px-5 flex-1 sm:flex-initial font-semibold"
                    onClick={() => setStep((s) => s + 1)}
                    disabled={!canNext}
                  >
                    Dalje <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    className="min-h-11 sm:min-h-9 px-5 flex-1 sm:flex-initial font-semibold"
                    onClick={finalize}
                    disabled={busy || !canNext}
                  >
                    {busy ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <FileText className="mr-2 h-4 w-4" />
                    )}
                    Izdaj i kreiraj revers
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {completed && (
        <ThermalReversDialog
          open={thermalOpen}
          onOpenChange={setThermalOpen}
          data={completed.thermalData}
        />
      )}
    </>
  );
}
