import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

export type WorkUnitItem = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  sort_order: number;
};

export function formatWorkUnitLabel(wu?: Pick<WorkUnitItem, "code" | "name"> | null): string {
  if (!wu) return "—";
  return `RJ: ${wu.code} ${wu.name}`.trim();
}

export function WorkUnitDialog({
  open,
  onOpenChange,
  editing,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing?: WorkUnitItem | null;
  onSaved?: (createdOrUpdated: WorkUnitItem) => void;
}) {
  const qc = useQueryClient();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [sortOrder, setSortOrder] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setCode(editing.code);
      setName(editing.name);
      setSortOrder(String(editing.sort_order ?? 0));
    } else {
      setCode("");
      setName("");
      setSortOrder("");
    }
  }, [open, editing]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim().toUpperCase();
    if (!cleanCode || !cleanName) {
      toast.error("Šifra i naziv radne jedinice su obavezni.");
      return;
    }

    const parsedOrder = sortOrder.trim() !== "" ? Number(sortOrder) : Number(cleanCode) || 0;
    const payload = {
      code: cleanCode,
      name: cleanName,
      description: `RJ: ${cleanCode} ${cleanName}`,
      sort_order: Number.isFinite(parsedOrder) ? parsedOrder : 0,
    };

    setSaving(true);
    try {
      let saved: WorkUnitItem;
      if (editing) {
        const { data, error } = await supabase
          .from("work_units")
          .update(payload)
          .eq("id", editing.id)
          .select("id,code,name,description,sort_order")
          .single();
        if (error) throw error;
        saved = data;
        toast.success(`Radna jedinica ${formatWorkUnitLabel(saved)} ažurirana`);
      } else {
        const { data, error } = await supabase
          .from("work_units")
          .insert(payload)
          .select("id,code,name,description,sort_order")
          .single();
        if (error) throw error;
        saved = data;
        toast.success(`Radna jedinica ${formatWorkUnitLabel(saved)} kreirana`);
      }

      qc.invalidateQueries({ queryKey: ["work-units"] });
      qc.invalidateQueries({ queryKey: ["work-units-admin"] });
      onSaved?.(saved);
      onOpenChange(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Izmeni radnu jedinicu" : "Nova radna jedinica"}</DialogTitle>
          <DialogDescription>
            Definiši šifru i naziv radne jedinice (npr. šifra <strong>025</strong>, naziv <strong>TEHNIKA</strong>).
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="wuCode">Šifra RJ *</Label>
              <Input
                id="wuCode"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="npr. 025"
                maxLength={20}
                required
              />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="wuName">Naziv radne jedinice *</Label>
              <Input
                id="wuName"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="npr. MAGACIN B"
                maxLength={120}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="wuSort">Redosled prikaza (opciono)</Label>
            <Input
              id="wuSort"
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              placeholder="Automatski po šifri"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Otkaži
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing ? "Sačuvaj" : "Dodaj RJ"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
