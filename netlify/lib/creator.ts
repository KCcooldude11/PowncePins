import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import type { HandlerEvent } from "@netlify/functions";

// Shared helpers for the creator portal functions. All creator data is read
// and written here with the service-role key; the browser never talks to
// these tables directly.

export const json = (body: unknown, statusCode = 200) => ({
  statusCode,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});

function normalizeSupabaseUrl(candidate: string | undefined) {
  if (!candidate) return null;
  const value = candidate.trim().replace(/^SUPABASE_URL\s*=\s*/i, "").replace(/^['"]|['"]$/g, "").trim();
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

let adminClient: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient | null {
  if (adminClient) return adminClient;
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL) || normalizeSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  adminClient = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  return adminClient;
}

export async function getUser(event: HandlerEvent, supabase: SupabaseClient): Promise<User | null> {
  const header = event.headers.authorization || event.headers.Authorization || "";
  const token = header.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}

export type Creator = {
  creator_id: string;
  name: string;
  email: string;
  royalty_rate: number;
  paypal_email: string | null;
  paypal_email_updated_at: string | null;
  tax_form_status: "missing" | "received" | "verified";
  joined_at: string | null;
};

export async function getCreatorForUser(supabase: SupabaseClient, userId: string): Promise<Creator | null> {
  const { data, error } = await supabase
    .from("creators")
    .select("creator_id, name, email, royalty_rate, paypal_email, paypal_email_updated_at, tax_form_status, joined_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data as Creator | null;
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function readBody(event: HandlerEvent): string {
  if (!event.body) return "";
  return event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
}

export function parseJson(event: HandlerEvent): Record<string, unknown> {
  try {
    const parsed = JSON.parse(readBody(event) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export const roundCents = (value: number) => Math.round(value * 100) / 100;
