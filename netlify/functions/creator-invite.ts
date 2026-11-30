import { createHash } from "node:crypto";
import type { Handler } from "@netlify/functions";
import { getCreatorForUser, getUser, json, parseJson, supabaseAdmin } from "../lib/creator";

// Invite links: https://powncepins.netlify.app/creator-join.html?invite=<token>
//   GET  /api/creator/invite?invite=<token>  -> who the invite is for (to greet them)
//   POST /api/creator/invite {invite}         -> link the signed-in account to that creator
// Tokens are created in SQL with create_creator_invite(); only their sha256 is stored.

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function maskEmail(email: string) {
  const [name, domain] = email.split("@");
  if (!domain) return "";
  return `${name.slice(0, 2)}${"*".repeat(Math.max(1, name.length - 2))}@${domain}`;
}

export const handler: Handler = async (event) => {
  const supabase = supabaseAdmin();
  if (!supabase) return json({ error: "The creator portal isn't configured yet." }, 503);

  const token =
    event.httpMethod === "GET"
      ? event.queryStringParameters?.invite || ""
      : String(parseJson(event).invite || "");
  if (!/^[a-f0-9]{48}$/.test(token)) return json({ error: "This invite link isn't valid." }, 400);

  try {
    const { data: invite, error } = await supabase
      .from("creator_invites")
      .select("id, creator_id, expires_at, used_at, creators(name, email, user_id)")
      .eq("token_hash", hashToken(token))
      .maybeSingle();
    if (error) throw error;

    const creator = invite?.creators as unknown as { name: string; email: string; user_id: string | null } | null;
    if (!invite || !creator) return json({ error: "This invite link isn't valid." }, 404);
    if (invite.used_at) return json({ error: "This invite link has already been used. Sign in to the creator portal instead.", used: true }, 410);
    if (new Date(invite.expires_at).getTime() < Date.now()) {
      return json({ error: "This invite link has expired. Ask Pownce Pins for a new one." }, 410);
    }

    if (event.httpMethod === "GET") {
      return json({ name: creator.name, emailHint: maskEmail(creator.email), email: creator.email });
    }
    if (event.httpMethod !== "POST") return json({ error: "Method not allowed" }, 405);

    const user = await getUser(event, supabase);
    if (!user) return json({ error: "Please sign in first." }, 401);

    const existing = await getCreatorForUser(supabase, user.id);
    if (existing && existing.creator_id !== invite.creator_id) {
      return json({ error: "This account is already linked to a different creator. Sign in with another email." }, 409);
    }
    if (creator.user_id && creator.user_id !== user.id) {
      return json({ error: "This creator profile is already linked to another account." }, 409);
    }

    // Claim the invite first so the same link can't be used twice at once.
    const { data: claimed, error: claimError } = await supabase
      .from("creator_invites")
      .update({ used_at: new Date().toISOString(), used_by: user.id })
      .eq("id", invite.id)
      .is("used_at", null)
      .select("id");
    if (claimError) throw claimError;
    if (!claimed?.length) return json({ error: "This invite link has already been used." }, 410);

    const { error: linkError } = await supabase
      .from("creators")
      .update({ user_id: user.id, joined_at: new Date().toISOString() })
      .eq("creator_id", invite.creator_id);
    if (linkError) throw linkError;

    return json({ ok: true, name: creator.name });
  } catch (error) {
    console.error("creator-invite failed", error);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
};
