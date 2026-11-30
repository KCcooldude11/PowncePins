import type { Handler } from "@netlify/functions";
import { getCreatorForUser, getUser, json, roundCents, supabaseAdmin } from "../lib/creator";

// GET /api/creator/summary — what the creator portal shows for the signed-in
// creator: pins sold and estimated royalties per pin, payouts, and payment
// settings. Individual orders are never sent to the browser. Test orders are
// left out of every total.

type Sale = {
  shopify_product_id: string;
  quantity: number;
  refunded_quantity: number;
  royalty_amount: number;
};

export const handler: Handler = async (event) => {
  if (event.httpMethod !== "GET") return json({ error: "Method not allowed" }, 405);

  const supabase = supabaseAdmin();
  if (!supabase) return json({ error: "The creator portal isn't configured yet." }, 503);

  try {
    const user = await getUser(event, supabase);
    if (!user) return json({ error: "Please sign in." }, 401);

    const creator = await getCreatorForUser(supabase, user.id);
    if (!creator) return json({ error: "This account isn't linked to a creator yet. Use the invite link we emailed you." }, 403);

    const [pinsResult, salesResult, payoutsResult] = await Promise.all([
      supabase
        .from("creator_pins")
        .select("shopify_product_id, site_product_id, title, image_url")
        .eq("creator_id", creator.creator_id)
        .order("created_at"),
      supabase
        .from("creator_sales")
        .select("shopify_product_id, quantity, refunded_quantity, royalty_amount")
        .eq("creator_id", creator.creator_id)
        .eq("is_test", false),
      supabase
        .from("creator_payouts")
        .select("id, amount, method, reference, period_label, paid_at")
        .eq("creator_id", creator.creator_id)
        .order("paid_at", { ascending: false }),
    ]);
    for (const result of [pinsResult, salesResult, payoutsResult]) {
      if (result.error) throw result.error;
    }

    const sales = (salesResult.data || []) as Sale[];
    const payouts = payoutsResult.data || [];

    const perPin = new Map<string, { units: number; royalties: number }>();
    for (const sale of sales) {
      const stats = perPin.get(sale.shopify_product_id) || { units: 0, royalties: 0 };
      stats.units += sale.quantity - sale.refunded_quantity;
      stats.royalties += Number(sale.royalty_amount);
      perPin.set(sale.shopify_product_id, stats);
    }

    const earned = sales.reduce((sum, sale) => sum + Number(sale.royalty_amount), 0);
    const paid = payouts.reduce((sum, payout) => sum + Number(payout.amount), 0);

    return json({
      creator: {
        name: creator.name,
        accountEmail: user.email,
        paypalEmail: creator.paypal_email,
        paypalEmailUpdatedAt: creator.paypal_email_updated_at,
        taxFormStatus: creator.tax_form_status,
        joinedAt: creator.joined_at,
      },
      pins: (pinsResult.data || []).map((pin) => {
        const stats = perPin.get(pin.shopify_product_id) || { units: 0, royalties: 0 };
        return {
          productId: pin.shopify_product_id,
          siteProductId: pin.site_product_id,
          title: pin.title,
          imageUrl: pin.image_url,
          units: stats.units,
          royalties: roundCents(stats.royalties),
        };
      }),
      payouts: payouts.map((payout) => ({
        id: payout.id,
        amount: Number(payout.amount),
        method: payout.method,
        reference: payout.reference,
        period: payout.period_label,
        paidAt: payout.paid_at,
      })),
      totals: {
        units: sales.reduce((sum, sale) => sum + sale.quantity - sale.refunded_quantity, 0),
        royaltiesEarned: roundCents(earned),
        paidOut: roundCents(paid),
        balance: roundCents(earned - paid),
      },
    });
  } catch (error) {
    console.error("creator-summary failed", error);
    return json({ error: "Your creator data couldn't be loaded right now." }, 500);
  }
};
