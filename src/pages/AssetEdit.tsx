import { Link, useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageContainer, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Plus } from "lucide-react";
import { AssetPhotos } from "@/components/assets/AssetPhotos";
import { WorkUnitDialog, formatWorkUnitLabel, type WorkUnitItem } from "@/components/assets/WorkUnitDialog";


export default function AssetEdit() {
  const { assetId } = useParams();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [wuDialogOpen, setWuDialogOpen] = useState(false);
  const [form, setForm] = useState({
    code: "", name: "", serial_number: "", description: "", qr_code: "",
    barcode: "", purchase_date: "", purchase_value: "", written_off_value: "",
    current_value: "", depreciation_rate: "",
    work_unit_id: "", quantity: "1", unit: "KOM",
  });

  const { data: asset, isLoading } = useQuery({
    queryKey: ["asset-edit", assetId],
    queryFn: async () => {
      if (!assetId) return null;
      return (await supabase.from("assets").select("*").eq("id", assetId).maybeSingle()).data;
    },
  });
  const { data: workUnits } = useQuery({
    queryKey: ["work-units"],
    queryFn: async () =>
      ((await supabase.from("work_units").select("id,code,name,description,sort_order").order("sort_order").order("code")).data ?? []) as WorkUnitItem[],
  });

  useEffect(() => {
    if (!asset) return;
    setForm({
      code: asset.code ?? "",
      name: asset.name ?? "",
      serial_number: asset.serial_number ?? "",
      description: asset.description ?? "",
      qr_code: asset.qr_code ?? "",
      barcode: asset.barcode ?? "",
      purchase_date: asset.purchase_date ?? "",
      purchase_value: asset.purchase_value != null ? String(asset.purchase_value) : "",
      written_off_value: asset.written_off_value != null ? String(asset.written_off_value) : "",
      current_value: asset.current_value != null ? String(asset.current_value) : "",
      depreciation_rate: asset.depreciation_rate != null ? String(asset.depreciation_rate) : "",
      work_unit_id: asset.work_unit_id ?? "",
      quantity: String(asset.quantity ?? 1),
      unit: asset.unit ?? "KOM",
    });
  }, [asset]);


  if (isLoading) return <PageContainer><div className="p-8 text-muted-foreground">Učitavanje…</div></PageContainer>;
  if (!asset) return <PageContainer><div className="p-8">Oprema nije pronađena.</div></PageContainer>;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedQty = form.quantity.trim() !== "" ? Number(form.quantity) : 1;
      const { error } = await supabase.from("assets").update({
        code: form.code.trim(),
        name: form.name.trim(),
        serial_number: form.serial_number.trim() || null,
        description: form.description.trim() || null,
        qr_code: form.qr_code.trim() || form.code.trim(),
        barcode: form.barcode.trim() || null,
        purchase_date: form.purchase_date || null,
        purchase_value: form.purchase_value.trim() !== "" ? Number(form.purchase_value) : null,
        written_off_value: form.written_off_value.trim() !== "" ? Number(form.written_off_value) : null,
        current_value: form.current_value.trim() !== "" ? Number(form.current_value) : null,
        depreciation_rate: form.depreciation_rate.trim() !== "" ? Number(form.depreciation_rate) : null,
        work_unit_id: form.work_unit_id || null,
        quantity: Number.isFinite(parsedQty) ? parsedQty : 1,
        unit: form.unit || "KOM",
      }).eq("id", assetId!);
      if (error) throw error;
      toast.success("Izmene sačuvane");
      navigate(`/assets/${assetId}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Izmena opreme"
        description={asset.name}
        actions={
          <Button variant="outline" asChild>
            <Link to={`/assets/${assetId}`}><ArrowLeft className="mr-2 h-4 w-4" />Nazad</Link>
          </Button>
        }
      />
      <Card className="card-elevated max-w-3xl">
        <CardContent className="p-6">
          <form onSubmit={onSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Šifra *"><Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required /></Field>
            <Field label="Naziv *"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
            <Field label="Serijski broj"><Input value={form.serial_number} onChange={(e) => setForm({ ...form, serial_number: e.target.value })} /></Field>
            <Field label="Barkod"><Input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} /></Field>
            <Field label="QR kod"><Input value={form.qr_code} onChange={(e) => setForm({ ...form, qr_code: e.target.value })} /></Field>
            <Field label="Radna jedinica (RJ)">
              <div className="flex gap-1.5">
                <Select value={form.work_unit_id} onValueChange={(v) => setForm({ ...form, work_unit_id: v })}>
                  <SelectTrigger className="flex-1"><SelectValue placeholder="Izaberi radnu jedinicu…" /></SelectTrigger>
                  <SelectContent>{workUnits?.map((wu) => <SelectItem key={wu.id} value={wu.id}>{formatWorkUnitLabel(wu)}</SelectItem>)}</SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => setWuDialogOpen(true)}
                  title="Dodaj novu radnu jedinicu"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </Field>
            <Field label="Dat. aktiv. / nabavke"><Input type="date" value={form.purchase_date} onChange={(e) => setForm({ ...form, purchase_date: e.target.value })} /></Field>
            <Field label="Nabavna vrednost (RSD)"><Input type="number" step="0.01" value={form.purchase_value} onChange={(e) => setForm({ ...form, purchase_value: e.target.value })} /></Field>
            <Field label="Otpisna vrednost (RSD)"><Input type="number" step="0.01" value={form.written_off_value} onChange={(e) => setForm({ ...form, written_off_value: e.target.value })} /></Field>
            <Field label="Sadašnja / trenutna vrednost (RSD)"><Input type="number" step="0.01" value={form.current_value} onChange={(e) => setForm({ ...form, current_value: e.target.value })} /></Field>
            <Field label="Stopa amortizacije (%)"><Input type="number" step="0.01" min="0" max="100" value={form.depreciation_rate} onChange={(e) => setForm({ ...form, depreciation_rate: e.target.value })} /></Field>
            <Field label="Količina"><Input type="number" step="any" min="0" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></Field>
            <Field label="Jedinica mere (JM)"><Input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Field>
            <div className="sm:col-span-2">
              <Field label="Opis"><Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
            </div>
            <div className="sm:col-span-2 flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => navigate(`/assets/${assetId}`)}>Otkaži</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Sačuvaj izmene
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="mt-8">
        <AssetPhotos assetId={assetId as string} />
      </div>
      <WorkUnitDialog
        open={wuDialogOpen}
        onOpenChange={setWuDialogOpen}
        onSaved={(wu) => setForm((prev) => ({ ...prev, work_unit_id: wu.id }))}
      />
    </PageContainer>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><Label>{label}</Label>{children}</div>;
}
