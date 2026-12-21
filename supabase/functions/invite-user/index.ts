import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_ROLES = new Set([
  "admin",
  "warehouse",
  "event_manager",
  "technician",
  "accounting",
  "director",
  "checkout_operator",
]);

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeActionLink(actionLink: string | undefined | null, redirectTo: string): string | null {
  if (!actionLink) return null;
  try {
    const linkUrl = new URL(actionLink);
    const targetOrigin = new URL(redirectTo).origin;
    const isLocalTarget = targetOrigin.includes("localhost") || targetOrigin.includes("127.0.0.1");

    const apiExternal = Deno.env.get("API_EXTERNAL_URL") ?? "";
    let extPrefix = "";
    try {
      extPrefix = new URL(apiExternal).pathname.replace(/\/+$/, "");
    } catch {
      // ignore invalid API_EXTERNAL_URL
    }
    if (!extPrefix && !isLocalTarget && (Deno.env.get("SUPABASE_URL") ?? "").includes("kong")) {
      extPrefix = "/supabase";
    }

    const isInternalHost =
      linkUrl.hostname.includes("kong") ||
      linkUrl.hostname === "localhost" ||
      linkUrl.hostname === "127.0.0.1";

    if (isLocalTarget) {
      if (isInternalHost) {
        return `http://127.0.0.1:54321${linkUrl.pathname}${linkUrl.search}`;
      }
      return actionLink;
    }

    const baseOrigin = isInternalHost ? targetOrigin : linkUrl.origin;
    const cleanPath =
      extPrefix && !linkUrl.pathname.startsWith(`${extPrefix}/`)
        ? `${extPrefix}${linkUrl.pathname}`
        : linkUrl.pathname;

    return `${baseOrigin}${cleanPath}${linkUrl.search}`;
  } catch {
    return actionLink;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Dozvoljen je samo POST metod." }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "Nedostaje autorizacioni token." }, 401);
    }
    const token = authHeader.slice(7).trim();

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey =
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
      Deno.env.get("SERVICE_SUPABASESERVICE_KEY") ??
      "";
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Edge funkcija nema podešene SUPABASE_URL/SERVICE_ROLE_KEY vrednosti." }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1) Verify caller identity & admin role
    const { data: callerData, error: callerErr } = await supabaseAdmin.auth.getUser(token);
    if (callerErr || !callerData.user) {
      return jsonResponse({ error: "Nevažeća sesija korisnika." }, 401);
    }

    const { data: adminRoleRow, error: roleCheckErr } = await supabaseAdmin
      .from("user_roles")
      .select("id")
      .eq("user_id", callerData.user.id)
      .eq("role", "admin")
      .limit(1)
      .maybeSingle();

    if (roleCheckErr || !adminRoleRow) {
      return jsonResponse({ error: "Samo administrator može pozivati nove korisnike." }, 403);
    }

    // 2) Parse and validate request payload
    const payload = await req.json().catch(() => ({}));
    const cleanEmail = String(payload.email ?? "").trim().toLowerCase();
    const cleanName = String(payload.full_name ?? "").trim();
    const requestedRole = String(payload.role ?? "warehouse").trim();
    const redirectTo =
      String(payload.redirectTo ?? "").trim() ||
      `${Deno.env.get("GOTRUE_SITE_URL") || "https://inventar.sumadijasajam.rs"}/set-password`;

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return jsonResponse({ error: "Unesite ispravnu email adresu." }, 400);
    }

    if (!ALLOWED_ROLES.has(requestedRole)) {
      return jsonResponse({ error: `Nepoznata uloga: ${requestedRole}` }, 400);
    }

    const smtpHost = (Deno.env.get("SMTP_HOST") ?? "").trim();
    let targetUserId: string | null = null;
    let emailSent = false;
    let smtpError: string | null = null;
    let inviteLink: string | null = null;
    let alreadyConfirmed = false;

    // 3) Attempt email invite if SMTP is configured; otherwise (or on SMTP error) generate a one-time invite link
    if (smtpHost) {
      const { data: inviteData, error: inviteErr } = await supabaseAdmin.auth.admin.inviteUserByEmail(
        cleanEmail,
        {
          data: cleanName ? { full_name: cleanName } : undefined,
          redirectTo,
        }
      );

      if (!inviteErr && inviteData?.user) {
        targetUserId = inviteData.user.id;
        emailSent = true;
      } else {
        const msg = inviteErr?.message || "";
        if (msg.toLowerCase().includes("already") && msg.toLowerCase().includes("registered")) {
          alreadyConfirmed = true;
        } else {
          smtpError = msg || "SMTP slanje nije uspelo.";
        }
      }
    }

    if (!emailSent && !alreadyConfirmed) {
      const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
        type: "invite",
        email: cleanEmail,
        options: {
          data: cleanName ? { full_name: cleanName } : undefined,
          redirectTo,
        },
      });

      if (linkErr) {
        const errMsg = linkErr.message || "";
        if (errMsg.toLowerCase().includes("already") && errMsg.toLowerCase().includes("registered")) {
          alreadyConfirmed = true;
        } else {
          return jsonResponse({ error: errMsg || "Greška pri kreiranju pozivnice." }, 400);
        }
      } else if (linkData?.user) {
        targetUserId = linkData.user.id;
        inviteLink = normalizeActionLink(linkData.properties?.action_link, redirectTo);
      }
    }

    if (alreadyConfirmed) {
      return jsonResponse(
        {
          error:
            "Korisnik sa ovom email adresom je već registrovan i aktivan. Dodelite mu ulogu direktno na listi korisnika.",
        },
        409
      );
    }

    if (!targetUserId) {
      return jsonResponse({ error: "Nije moguće kreirati nalog korisnika." }, 500);
    }

    // 4) Override default handle_new_user() role with the exact pre-assigned role
    await supabaseAdmin.from("user_roles").delete().eq("user_id", targetUserId);
    const { error: assignErr } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: targetUserId, role: requestedRole });
    if (assignErr) {
      return jsonResponse({ error: `Korisnik je kreiran, ali dodela uloge nije uspela: ${assignErr.message}` }, 500);
    }

    // Ensure profile has full_name if supplied
    if (cleanName) {
      await supabaseAdmin
        .from("profiles")
        .upsert({ id: targetUserId, full_name: cleanName }, { onConflict: "id" });
    }

    return jsonResponse({
      success: true,
      userId: targetUserId,
      email: cleanEmail,
      role: requestedRole,
      emailSent,
      smtpConfigured: Boolean(smtpHost),
      smtpError,
      inviteLink,
    });
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || "Neočekivana greška." }, 500);
  }
});
