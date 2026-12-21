import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageContainer, PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ROLE_LABELS, ROLE_DESCRIPTIONS } from "@/features/rbac/permissions";
import { useAuth, type AppRole } from "@/features/auth/use-auth";
import { toast } from "sonner";
import {
  Trash2,
  ShieldCheck,
  UserPlus,
  Mail,
  Clock,
  CheckCircle2,
  Copy,
  Send,
  RefreshCw,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatDateTime, initials } from "@/lib/format";

const ROLES = Object.keys(ROLE_LABELS) as AppRole[];

type AdminUserRow = {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  active: boolean;
  invited_at: string | null;
  email_confirmed_at: string | null;
  last_sign_in_at: string | null;
  created_at: string | null;
};

type InviteResponse = {
  success?: boolean;
  userId?: string;
  email?: string;
  role?: AppRole;
  emailSent?: boolean;
  smtpConfigured?: boolean;
  smtpError?: string | null;
  inviteLink?: string | null;
  error?: string;
};

export default function SettingsUsers() {
  const qc = useQueryClient();
  const { hasRole, user } = useAuth();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<AppRole>("warehouse");
  const [generatedLink, setGeneratedLink] = useState<{
    email: string;
    role: AppRole;
    link: string;
    smtpError?: string | null;
  } | null>(null);
  const [userToDelete, setUserToDelete] = useState<AdminUserRow | null>(null);

  const { data: usersData } = useQuery({
    queryKey: ["admin-users-list"],
    queryFn: async (): Promise<AdminUserRow[]> => {
      const { data, error } = await (supabase as any).rpc("admin_list_users");
      if (!error && Array.isArray(data)) {
        return data as AdminUserRow[];
      }
      // Graceful fallback if RPC is not deployed yet
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url, active")
        .order("full_name");
      return (profs ?? []).map((p) => ({
        id: p.id,
        email: p.id === user?.id ? user.email ?? null : null,
        full_name: p.full_name,
        avatar_url: p.avatar_url,
        active: p.active ?? true,
        invited_at: null,
        email_confirmed_at: null,
        last_sign_in_at: null,
        created_at: null,
      }));
    },
  });

  const users: AdminUserRow[] = [...(usersData ?? [])];
  if (user && !users.some((p) => p.id === user.id)) {
    users.unshift({
      id: user.id,
      email: user.email ?? null,
      full_name: user.email?.split("@")[0] || "Trenutni korisnik",
      avatar_url: null,
      active: true,
      invited_at: null,
      email_confirmed_at: null,
      last_sign_in_at: null,
      created_at: null,
    });
  }

  const { data: allRoles } = useQuery({
    queryKey: ["all-roles"],
    queryFn: async () => (await supabase.from("user_roles").select("*")).data ?? [],
  });

  const addRole = useMutation({
    mutationFn: async ({ user_id, role }: { user_id: string; role: AppRole }) => {
      const { error } = await supabase.from("user_roles").insert({ user_id, role });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Uloga dodata");
      qc.invalidateQueries({ queryKey: ["all-roles"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const removeRole = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("user_roles").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["all-roles"] }),
    onError: (e) => toast.error((e as Error).message),
  });

  const inviteMut = useMutation({
    mutationFn: async (payload: { email: string; full_name: string; role: AppRole }) => {
      const redirectTo = `${window.location.origin}/set-password`;
      const { data, error } = await supabase.functions.invoke<InviteResponse>("invite-user", {
        body: {
          email: payload.email.trim(),
          full_name: payload.full_name.trim(),
          role: payload.role,
          redirectTo,
        },
      });
      if (error) {
        // supabase.functions.invoke attaches FunctionsHttpError with response body
        let msg = error.message;
        try {
          const ctx = (error as unknown as { context?: Response }).context;
          if (ctx) {
            const body = await ctx.json();
            if (body?.error) msg = body.error;
          }
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return data as InviteResponse;
    },
    onSuccess: (res, vars) => {
      qc.invalidateQueries({ queryKey: ["admin-users-list"] });
      qc.invalidateQueries({ queryKey: ["all-roles"] });

      if (res.emailSent) {
        toast.success(`Pozivnica je poslata na ${vars.email} (${ROLE_LABELS[vars.role]})!`);
        setInviteOpen(false);
        setInviteEmail("");
        setInviteName("");
        setGeneratedLink(null);
      } else if (res.inviteLink) {
        setGeneratedLink({
          email: res.email || vars.email,
          role: (res.role as AppRole) || vars.role,
          link: res.inviteLink,
          smtpError: res.smtpError,
        });
        setInviteOpen(true);
        toast.info("Korisnik je dodat sa ulogom! Kopirajte pozivni link (SMTP nije podešen).");
      }
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const deleteUserMut = useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await (supabase as any).rpc("admin_delete_user", { p_user_id: userId });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Korisnik je obrisan");
      setUserToDelete(null);
      qc.invalidateQueries({ queryKey: ["admin-users-list"] });
      qc.invalidateQueries({ queryKey: ["all-roles"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const handleOpenInvite = () => {
    setGeneratedLink(null);
    setInviteEmail("");
    setInviteName("");
    setInviteRole("warehouse");
    setInviteOpen(true);
  };

  const handleCopyInviteLink = async () => {
    if (!generatedLink?.link) return;
    try {
      await navigator.clipboard.writeText(generatedLink.link);
      toast.success("Pozivni link je kopiran!");
    } catch {
      toast.error("Kopiranje nije uspelo — označite i kopirajte ručno.");
    }
  };

  if (!hasRole("admin")) {
    return (
      <PageContainer>
        <div className="p-8">Nemaš dozvolu za pristup.</div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title="Upravljanje korisnicima"
        description="Pozivanje kolega putem emaila, dodeljivanje uloga i nivoa pristupa"
        actions={
          <Button onClick={handleOpenInvite} className="gap-2">
            <UserPlus className="h-4 w-4" />
            Pozovi korisnika
          </Button>
        }
      />

      <div className="grid gap-4">
        {users.map((p) => {
          const userRoles = allRoles?.filter((r) => r.user_id === p.id) ?? [];
          const available = ROLES.filter((r) => !userRoles.some((ur) => ur.role === r));
          const isAdmin = userRoles.some((ur) => ur.role === "admin");
          const isPendingInvite = Boolean(p.invited_at && !p.email_confirmed_at);
          const primaryRole = (userRoles[0]?.role as AppRole) || "warehouse";

          return (
            <Card key={p.id} className={`card-elevated overflow-hidden ${isAdmin ? "border-primary/50" : ""}`}>
              <div className="p-5 flex flex-col lg:flex-row gap-5 items-start lg:items-center">
                {/* User Info */}
                <div className="flex items-center gap-4 min-w-64">
                  <Avatar className="h-12 w-12 border shadow-sm">
                    <AvatarImage src={p.avatar_url || ""} />
                    <AvatarFallback className="bg-primary/10 text-primary font-semibold">
                      {initials(p.full_name || p.email || "Korisnik")}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <div className="font-semibold text-base flex flex-wrap items-center gap-1.5">
                      <span className="truncate">{p.full_name || p.email || "Nepoznati korisnik"}</span>
                      {isAdmin && <ShieldCheck className="h-4 w-4 text-primary shrink-0" />}
                      {isPendingInvite ? (
                        <Badge
                          variant="outline"
                          className="text-[10px] py-0 px-1.5 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1"
                        >
                          <Clock className="h-3 w-3" /> Čeka prihvatanje
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-[10px] py-0 px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Aktivan
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                      {p.email ? (
                        <span className="flex items-center gap-1 font-mono">
                          <Mail className="h-3 w-3" /> {p.email}
                        </span>
                      ) : (
                        <span className="font-mono">ID: {p.id.substring(0, 8)}...</span>
                      )}
                      {p.last_sign_in_at && (
                        <span>· Prijava: {formatDateTime(p.last_sign_in_at)}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Roles & Permissions */}
                <div className="flex-1 space-y-2 w-full">
                  <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
                    Aktivne uloge i dozvole
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {userRoles.map((r) => (
                      <Badge
                        key={r.id}
                        variant={r.role === "admin" ? "default" : "secondary"}
                        className="pl-2 pr-1 py-1 h-auto flex items-center gap-1.5"
                      >
                        <div className="flex flex-col items-start text-left">
                          <span className="font-semibold text-[11px] leading-tight">
                            {ROLE_LABELS[r.role as AppRole]}
                          </span>
                          <span className="text-[9px] opacity-70 leading-tight font-normal hidden sm:block">
                            {ROLE_DESCRIPTIONS[r.role as AppRole]}
                          </span>
                        </div>
                        {!(r.role === "admin" && p.id === user?.id) && (
                          <button
                            onClick={() => removeRole.mutate(r.id)}
                            className="ml-1 p-1 hover:bg-black/10 dark:hover:bg-white/10 rounded transition-colors cursor-pointer"
                            title="Ukloni ulogu"
                          >
                            <Trash2 className="h-3.5 w-3.5 opacity-70 hover:opacity-100 text-destructive" />
                          </button>
                        )}
                      </Badge>
                    ))}
                    {!userRoles.length && (
                      <span className="text-sm text-muted-foreground italic bg-muted/50 px-3 py-1.5 rounded-md border">
                        Korisnik nema dodeljene uloge
                      </span>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 w-full lg:w-auto">
                  {available.length > 0 && (
                    <div className="flex-1 sm:w-52">
                      <Select onValueChange={(v) => addRole.mutate({ user_id: p.id, role: v as AppRole })}>
                        <SelectTrigger className="w-full bg-background">
                          <SelectValue placeholder="+ Dodaj ulogu..." />
                        </SelectTrigger>
                        <SelectContent>
                          {available.map((r) => (
                            <SelectItem key={r} value={r}>
                              <div className="flex flex-col items-start">
                                <span className="font-medium">{ROLE_LABELS[r]}</span>
                                <span className="text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[r]}</span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {isPendingInvite && p.email && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9 gap-1.5 text-xs"
                      title="Pošalji ponovo ili generiši novi pozivni link"
                      disabled={inviteMut.isPending}
                      onClick={() =>
                        inviteMut.mutate({
                          email: p.email!,
                          full_name: p.full_name || "",
                          role: primaryRole,
                        })
                      }
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Pozivnica
                    </Button>
                  )}

                  {p.id !== user?.id && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 text-muted-foreground hover:text-destructive"
                      title="Obriši korisnika"
                      onClick={() => setUserToDelete(p)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          );
        })}

        {users.length === 0 && (
          <div className="p-8 text-center text-muted-foreground border rounded-lg">
            Nema registrovanih korisnika.
          </div>
        )}
      </div>

      {/* MODAL: Invite User via Email + Pre-Assigned Role */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-primary" />
              Pozovi korisnika putem emaila
            </DialogTitle>
            <DialogDescription>
              Unesite email adresu zaposlenog i dodelite mu početnu ulogu u sistemu pre nego što prihvati pozivnicu.
            </DialogDescription>
          </DialogHeader>

          {generatedLink ? (
            <div className="space-y-4 py-2 text-xs">
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 space-y-1.5">
                <div className="font-bold text-sm">
                  Nalog za {generatedLink.email} je kreiran ({ROLE_LABELS[generatedLink.role]})
                </div>
                <p>
                  {generatedLink.smtpError
                    ? `Slanje mejla nije uspelo (${generatedLink.smtpError}), pa možete ručno poslati ovaj jednokratni pozivni link:`
                    : "SMTP server na Proxmox-u još nije podešen za automatsko slanje emaila. Pošaljite kolegi ovaj jednokratni pozivni link:"}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label>Jednokratni pozivni link za aktivaciju i postavljanje lozinke</Label>
                <div className="flex items-center gap-2">
                  <Input value={generatedLink.link} readOnly className="font-mono text-[11px]" />
                  <Button type="button" size="sm" onClick={handleCopyInviteLink} className="gap-1.5 shrink-0">
                    <Copy className="h-3.5 w-3.5" />
                    Kopiraj
                  </Button>
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setInviteOpen(false)}>
                  Zatvori
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                inviteMut.mutate({ email: inviteEmail, full_name: inviteName, role: inviteRole });
              }}
              className="space-y-4 py-2"
            >
              <div className="space-y-1.5">
                <Label htmlFor="invite-email">Email adresa *</Label>
                <Input
                  id="invite-email"
                  type="email"
                  required
                  placeholder="kolega@sumadijasajam.rs"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="invite-name">Ime i prezime</Label>
                <Input
                  id="invite-name"
                  type="text"
                  placeholder="npr. Marko Marković"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Početna uloga korisnika *</Label>
                <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as AppRole)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        <div className="flex flex-col items-start text-left">
                          <span className="font-medium">{ROLE_LABELS[r]}</span>
                          <span className="text-[11px] text-muted-foreground">{ROLE_DESCRIPTIONS[r]}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
                  Odustani
                </Button>
                <Button type="submit" disabled={inviteMut.isPending || !inviteEmail.trim()} className="gap-2">
                  <Send className="h-4 w-4" />
                  {inviteMut.isPending ? "Slanje..." : "Pošalji pozivnicu"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* MODAL: Delete User Confirmation */}
      <AlertDialog open={!!userToDelete} onOpenChange={(o) => !o && setUserToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Brisanje korisnika</AlertDialogTitle>
            <AlertDialogDescription>
              Da li ste sigurni da želite trajno da obrišete korisnika{" "}
              <strong>{userToDelete?.email || userToDelete?.full_name}</strong>? Korisnik će odmah izgubiti pristup aplikaciji.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Odustani</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => userToDelete && deleteUserMut.mutate(userToDelete.id)}
            >
              Potvrdi brisanje
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}
