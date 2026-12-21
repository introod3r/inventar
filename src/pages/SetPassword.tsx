import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/features/auth/use-auth";
import { useCompanySettings } from "@/features/company/use-company-settings";
import { PackageSearch, Loader2, Eye, EyeOff, KeyRound } from "lucide-react";
import { toast } from "sonner";

export default function SetPassword() {
  const { user, profile, refresh } = useAuth();
  const { settings } = useCompanySettings();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const initialName =
      profile?.full_name ||
      (user?.user_metadata?.full_name as string | undefined) ||
      "";
    if (initialName && !fullName) {
      setFullName(initialName);
    }
  }, [profile?.full_name, user?.user_metadata, fullName]);

  const companyTitle = settings.short_name || settings.name || "Inventar";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError("Lozinka mora imati najmanje 6 karaktera.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Lozinke se ne podudaraju.");
      return;
    }

    setSaving(true);
    try {
      const trimmedName = fullName.trim();
      const { error: authErr } = await supabase.auth.updateUser({
        password,
        data: trimmedName ? { full_name: trimmedName } : undefined,
      });
      if (authErr) throw authErr;

      if (user?.id && trimmedName) {
        await supabase.from("profiles").update({ full_name: trimmedName }).eq("id", user.id);
      }

      await refresh();
      toast.success("Lozinka je uspešno postavljena! Dobrodošli u sistem.");
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError((err as Error).message || "Greška pri čuvanju lozinke.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-background">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-center gap-2.5 font-semibold text-lg">
          {settings.logo_url ? (
            <img
              src={settings.logo_url}
              alt={companyTitle}
              className="h-9 w-auto max-w-28 object-contain rounded-md"
            />
          ) : (
            <span className="grid place-items-center w-9 h-9 rounded-lg bg-primary text-primary-foreground">
              <PackageSearch className="w-5 h-5" />
            </span>
          )}
          <span>{companyTitle}</span>
        </div>

        <div className="rounded-xl border bg-card text-card-foreground shadow card-elevated">
          <div className="flex flex-col space-y-1.5 p-6">
            <div className="font-semibold tracking-tight text-2xl flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-primary" />
              Postavljanje lozinke
            </div>
            <div className="text-sm text-muted-foreground">
              {user?.email ? (
                <>
                  Aktivacija naloga za <strong className="text-foreground">{user.email}</strong>
                </>
              ) : (
                "Unesite lozinku za buduće prijave u aplikaciju."
              )}
            </div>
          </div>

          <div className="p-6 pt-0">
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-3 rounded-md bg-destructive/10 text-destructive text-sm font-medium border border-destructive/20 text-center">
                  {error}
                </div>
              )}

              <div className="space-y-2">
                <label className="text-sm font-medium leading-none" htmlFor="fullName">
                  Ime i prezime
                </label>
                <input
                  id="fullName"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="npr. Marko Marković"
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm"
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium leading-none" htmlFor="newPassword">
                  Nova lozinka
                </label>
                <div className="relative">
                  <input
                    id="newPassword"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Najmanje 6 karaktera"
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 pr-10 text-base shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium leading-none" htmlFor="confirmPassword">
                  Potvrdi lozinku
                </label>
                <input
                  id="confirmPassword"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ponovite lozinku"
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium bg-primary text-primary-foreground shadow hover:bg-primary/90 h-9 px-4 py-2 w-full disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : "Sačuvaj lozinku i uđi"}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
