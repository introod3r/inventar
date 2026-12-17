import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageContainer, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
import { Building2, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  WorkUnitDialog,
  formatWorkUnitLabel,
  type WorkUnitItem,
} from "@/components/assets/WorkUnitDialog";

export default function SettingsWorkUnits() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<WorkUnitItem | null>(null);
  const [toDelete, setToDelete] = useState<WorkUnitItem | null>(null);

  const { data: workUnits = [], isLoading } = useQuery({
    queryKey: ["work-units-admin"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("work_units")
        .select("id,code,name,description,sort_order")
        .order("sort_order", { ascending: true })
        .order("code", { ascending: true });
      if (error) throw error;
      return (data ?? []) as WorkUnitItem[];
    },
  });

  const { data: counts } = useQuery({
    queryKey: ["work-units-asset-counts"],
    queryFn: async () => {
      const { data, error } = await supabase.from("assets").select("work_unit_id");
      if (error) throw error;
      const map = new Map<string, number>();
      for (const a of data ?? []) {
        if (a.work_unit_id) map.set(a.work_unit_id, (map.get(a.work_unit_id) ?? 0) + 1);
      }
      return map;
    },
  });

  const startCreate = () => {
    setEditing(null);
    setOpen(true);
  };

  const startEdit = (wu: WorkUnitItem) => {
    setEditing(wu);
    setOpen(true);
  };

  const onDelete = async () => {
    if (!toDelete) return;
    try {
      const inUse = (counts?.get(toDelete.id) ?? 0) > 0;
      if (inUse) {
        toast.error("Ne možete obrisati radnu jedinicu u kojoj postoji oprema.");
        setToDelete(null);
        return;
      }
      const { error } = await supabase.from("work_units").delete().eq("id", toDelete.id);
      if (error) throw error;
      toast.success("Radna jedinica obrisana");
      setToDelete(null);
      qc.invalidateQueries({ queryKey: ["work-units-admin"] });
      qc.invalidateQueries({ queryKey: ["work-units"] });
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Radne Jedinice (RJ)"
        description="Upravljanje organizacionim i računovodstvenim radnim jedinicama (npr. RJ: 003 HALA, RJ: 005 DIREKCIJA)"
        actions={
          <Button onClick={startCreate}>
            <Plus className="mr-2 h-4 w-4" /> Nova radna jedinica
          </Button>
        }
      />

      <Card className="overflow-hidden card-elevated">
        {isLoading ? (
          <div className="p-12 text-center text-muted-foreground">Učitavanje…</div>
        ) : !workUnits.length ? (
          <div className="p-12 text-center">
            <Building2 className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
            <h3 className="font-medium">Nema radnih jedinica</h3>
            <p className="text-sm text-muted-foreground mt-1">
              Dodajte prvu radnu jedinicu za grupisanje osnovnih sredstava.
            </p>
            <Button className="mt-4" onClick={startCreate}>
              <Plus className="mr-2 h-4 w-4" /> Nova radna jedinica
            </Button>
          </div>
        ) : (
          <div className="divide-y">
            <div className="hidden md:grid grid-cols-12 gap-4 px-4 py-3 text-xs uppercase tracking-wider text-muted-foreground bg-muted/40 font-medium">
              <div className="col-span-2">Šifra RJ</div>
              <div className="col-span-5">Naziv radne jedinice</div>
              <div className="col-span-2 text-right">Sredstava</div>
              <div className="col-span-3 text-right">Akcije</div>
            </div>
            {workUnits.map((wu) => {
              const count = counts?.get(wu.id) ?? 0;
              return (
                <div key={wu.id} className="grid grid-cols-12 gap-4 px-4 py-3 items-center">
                  <div className="col-span-4 md:col-span-2">
                    <Badge variant="outline" className="font-mono font-bold">
                      {wu.code}
                    </Badge>
                  </div>
                  <div className="col-span-8 md:col-span-5 font-medium flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-primary shrink-0" />
                    <span>{formatWorkUnitLabel(wu)}</span>
                  </div>
                  <div className="col-span-6 md:col-span-2 text-sm md:text-right font-mono">
                    {count} stavki
                  </div>
                  <div className="col-span-6 md:col-span-3 flex justify-end gap-1">
                    <Button variant="ghost" size="sm" asChild className="text-xs gap-1">
                      <Link to={`/assets?rj=${wu.id}`}>
                        Oprema <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => startEdit(wu)} aria-label="Izmeni">
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setToDelete(wu)}
                      aria-label="Obriši"
                      disabled={count > 0}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <WorkUnitDialog open={open} onOpenChange={setOpen} editing={editing} />

      <AlertDialog open={!!toDelete} onOpenChange={(v) => !v && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Obrisati radnu jedinicu?</AlertDialogTitle>
            <AlertDialogDescription>
              Radna jedinica „{formatWorkUnitLabel(toDelete)}” će biti trajno obrisana.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Otkaži</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete}>Obriši</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}
