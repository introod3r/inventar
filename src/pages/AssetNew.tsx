import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageContainer, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { WorkUnitDialog, formatWorkUnitLabel, type WorkUnitItem } from "@/components/assets/WorkUnitDialog";


export default function AssetNew() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initCode = searchParams.get("code") ?? "";
  const [saving, setSaving] = useState(false);
  const [wuDialogOpen, setWuDialogOpen] = useState(false);
  const [form, setForm] = useState({
    code: initCode,
    name: "",
    serial_number: "",
    description: "",
    qr_code: initCode,
    barcode: "",
    purchase_date: "",
    purchase_value: "",
    written_off_value: "",
    current_value: "",
    depreciation_rate: "",
    work_unit_id: "",
    quantity: "1",
    unit: "KOM",
  });

  const { data: workUnits } = useQuery({
    queryKey: ["work-units"],
    queryFn: async () =>
      ((await supabase.from("work_units").select("id,code,name,description,sort_order").order("sort_order").order("code")).data ?? []) as WorkUnitItem[],
  });

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const purchaseVal = form.purchase_value.trim() !== "" ? Number(form.purchase_value) : null;
      const writtenOffVal = form.written_off_value.trim() !== "" ? Number(form.written_off_value) : null;
      const currentVal = form.current_value.trim() !== "" ? Number(form.current_value) : purchaseVal;
      const amortRate = form.depreciation_rate.trim() !== "" ? Number(form.depreciation_rate) : null;
      const parsedQty = form.quantity.trim() !== "" ? Number(form.quantity) : 1;
      const { data, error } = await supabase
        .from("assets")
        .insert({
          code: form.code.trim(),
          name: form.name.trim(),
          serial_number: form.serial_number.trim() || null,
          description: form.description.trim() || null,
          qr_code: form.qr_code.trim() || form.code.trim(),
          barcode: form.barcode.trim() || null,
          purchase_date: form.purchase_date || null,
          purchase_value: purchaseVal,
          written_off_value: writtenOffVal,
          current_value: currentVal,
          depreciation_rate: amortRate,
          work_unit_id: form.work_unit_id || null,
          quantity: Number.isFinite(parsedQty) ? parsedQty : 1,
          unit: form.unit || "KOM",
          created_by: user?.id ?? null,
        })
        .select("id")
        .single();
      if (error) throw error;
      toast.success("Oprema kreirana");
      navigate(`/assets/${data.id}`);
    } catch (e) {
      const err = e as Error;
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageContainer>
      <PageHeader title="Nova oprema" description="Unesi podatke o osnovnom sredstvu" />
      <Card className="card-elevated max-w-3xl">
        <CardContent className="p-6">
          <form onSubmit={onSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Šifra *" required>
              <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
            </Field>
            <Field label="Naziv *" required>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </Field>
            <Field label="Serijski broj">
              <Input value={form.serial_number} onChange={(e) => setForm({ ...form, serial_number: e.target.value })} />
            </Field>
            <Field label="Barkod">
              <Input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
            </Field>
            <Field label="QR kod">
              <Input value={form.qr_code} onChange={(e) => setForm({ ...form, qr_code: e.target.value })} placeholder="Default = šifra" />
            </Field>
            <Field label="Radna jedinica (RJ)">
              <div className="flex gap-1.5">
                <Select value={form.work_unit_id} onValueChange={(v) => setForm({ ...form, work_unit_id: v })}>
                  <SelectTrigger className="flex-1"><SelectValue placeholder="Izaberi radnu jedinicu…" /></SelectTrigger>
                  <SelectContent>
                    {workUnits?.map((wu) => (
                      <SelectItem key={wu.id} value={wu.id}>{formatWorkUnitLabel(wu)}</SelectItem>
                    ))}
                  </SelectContent>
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
            <Field label="Dat. aktiv. / nabavke">
              <Input type="date" value={form.purchase_date} onChange={(e) => setForm({ ...form, purchase_date: e.target.value })} />
            </Field>
            <Field label="Nabavna vrednost (RSD)">
              <Input type="number" step="0.01" value={form.purchase_value} onChange={(e) => setForm({ ...form, purchase_value: e.target.value })} />
            </Field>
            <Field label="Otpisna vrednost (RSD)">
              <Input type="number" step="0.01" value={form.written_off_value} onChange={(e) => setForm({ ...form, written_off_value: e.target.value })} />
            </Field>
            <Field label="Sadašnja / trenutna vrednost (RSD)">
              <Input type="number" step="0.01" value={form.current_value} onChange={(e) => setForm({ ...form, current_value: e.target.value })} placeholder="Ako je prazno = nabavna" />
            </Field>
            <Field label="Stopa amortizacije (%)">
              <Input type="number" step="0.01" min="0" max="100" value={form.depreciation_rate} onChange={(e) => setForm({ ...form, depreciation_rate: e.target.value })} placeholder="npr. 15" />
            </Field>
            <Field label="Količina">
              <Input type="number" step="any" min="0" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            </Field>
            <Field label="Jedinica mere (JM)">
              <Input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="KOM, M², PAK..." />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Opis">
                <Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </Field>
            </div>

            <div className="sm:col-span-2 flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => navigate("/assets")}>Otkaži</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Sačuvaj
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      <WorkUnitDialog
        open={wuDialogOpen}
        onOpenChange={setWuDialogOpen}
        onSaved={(wu) => setForm((prev) => ({ ...prev, work_unit_id: wu.id }))}
      />
    </PageContainer>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}{required ? "" : ""}</Label>
      {children}
    </div>
  );
}
