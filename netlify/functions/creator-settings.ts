import type { Handler } from "@netlify/functions";
import { EMAIL_PATTERN, getCreatorForUser, getUser, json, parseJson, supabaseAdmin } from "../lib/creator";

// POST /api/creator/settings {paypalEmail}
// Changing where royalties are paid is the most sensitive thing a creator can
// do, so it needs a fresh sign-in (password re-entered in the last 10 minutes),
// and every change is logged in creator_settings_log.

const REAUTH_WINDOW_MS = 10 * 60 * 1000;

export const handler: Handler = async (event) => {
  if (event.httpMethod !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabase = supabaseAdmin();
  if (!supabase) return json({ error: "The creator portal isn't configured yet." }, 503);

  try {
    const user = await getUser(event, supabase);
    if (!user) return json({ error: "Please sign in." }, 401);

    const creator = await getCreatorForUser(supabase, user.id);
    if (!creator) return json({ error: "This account isn't linked to a creator." }, 403);

    const lastSignIn = user.last_sign_in_at ? new Date(user.last_sign_in_at).getTime() : 0;
    if (Date.now() - lastSignIn > REAUTH_WINDOW_MS) {
      return json({ error: "Please confirm your password to change payment details.", reauth: true }, 401);
    }

    const paypalEmail = String(parseJson(event).paypalEmail || "").trim().toLowerCase();
    if (!EMAIL_PATTERN.test(paypalEmail) || paypalEmail.length > 254) {
      return json({ error: "Enter a valid PayPal email address." }, 400);
    }
    if (paypalEmail === creator.paypal_email) return json({ ok: true, paypalEmail, unchanged: true });

    const now = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("creators")
      .update({ paypal_email: paypalEmail, paypal_email_updated_at: now })
      .eq("creator_id", creator.creator_id);
    if (updateError) throw updateError;

    const { error: logError } = await supabase.from("creator_settings_log").insert({
      creator_id: creator.creator_id,
      field: "paypal_email",
      old_value: creator.paypal_email,
      new_value: paypalEmail,
      changed_by: user.id,
    });
    if (logError) console.error("creator-settings: log insert failed", logError);

    return json({ ok: true, paypalEmail, updatedAt: now });
  } catch (error) {
    console.error("creator-settings failed", error);
    return json({ error: "Your payment details couldn't be saved. Please try again." }, 500);
  }
};
