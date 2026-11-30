import type { Handler } from "@netlify/functions";
import { getCreatorForUser, getUser, json, roundCents, supabaseAdmin } from "../lib/creator";

// GET /api/creator/summary — everything the creator portal shows for the
// signed-in creator: their pins, sales ledger, payouts and payment settings.
// Test orders are returned (labelled) but left out of every total.

const MAX_SALES = 1000;

type Sale = {
  id: string;
  order_name: string | null;
  shopify_product_id: string;
  pin_title: string;
  quantity: number;
  refunded_quantity: number;
  net_sales: number;
  refunded_amount: number;
  royalty_rate: number;
  royalty_amount: number;
  is_preorder: boolean;
  is_test: boolean;
  ordered_at: string;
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
        .select("shopify_product_id, site_product_id, title, image_url, royalty_rate")
        .eq("creator_id", creator.creator_id)
        .order("created_at"),
      supabase
        .from("creator_sales")
        .select("id, order_name, shopify_product_id, pin_title, quantity, refunded_quantity, net_sales, refunded_amount, royalty_rate, royalty_amount, is_preorder, is_test, ordered_at")
        .eq("creator_id", creator.creator_id)
        .order("ordered_at", { ascending: false })
        .limit(MAX_SALES),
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
    const live = sales.filter((sale) => !sale.is_test);

    const perPin = new Map<string, { units: number; netSales: number; royalties: number }>();
    for (const sale of live) {
      const stats = perPin.get(sale.shopify_product_id) || { units: 0, netSales: 0, royalties: 0 };
      stats.units += sale.quantity - sale.refunded_quantity;
      stats.netSales += Number(sale.net_sales) - Number(sale.refunded_amount);
      stats.royalties += Number(sale.royalty_amount);
      perPin.set(sale.shopify_product_id, stats);
    }

    const earned = live.reduce((sum, sale) => sum + Number(sale.royalty_amount), 0);
    const paid = payouts.reduce((sum, payout) => sum + Number(payout.amount), 0);

    return json({
      creator: {
        name: creator.name,
        email: creator.email,
        accountEmail: user.email,
        royaltyRate: Number(creator.royalty_rate),
        paypalEmail: creator.paypal_email,
        paypalEmailUpdatedAt: creator.paypal_email_updated_at,
        taxFormStatus: creator.tax_form_status,
        joinedAt: creator.joined_at,
      },
      pins: (pinsResult.data || []).map((pin) => {
        const stats = perPin.get(pin.shopify_product_id) || { units: 0, netSales: 0, royalties: 0 };
        return {
          productId: pin.shopify_product_id,
          siteProductId: pin.site_product_id,
          title: pin.title,
          imageUrl: pin.image_url,
          royaltyRate: Number(pin.royalty_rate ?? creator.royalty_rate),
          units: stats.units,
          netSales: roundCents(stats.netSales),
          royalties: roundCents(stats.royalties),
        };
      }),
      sales: sales.map((sale) => ({
        id: sale.id,
        orderName: sale.order_name,
        productId: sale.shopify_product_id,
        pinTitle: sale.pin_title,
        quantity: sale.quantity,
        refundedQuantity: sale.refunded_quantity,
        netSales: Number(sale.net_sales),
        refundedAmount: Number(sale.refunded_amount),
        royaltyRate: Number(sale.royalty_rate),
        royalty: Number(sale.royalty_amount),
        preorder: sale.is_preorder,
        test: sale.is_test,
        orderedAt: sale.ordered_at,
      })),
      salesTruncated: sales.length === MAX_SALES,
      payouts: payouts.map((payout) => ({
        id: payout.id,
        amount: Number(payout.amount),
        method: payout.method,
        reference: payout.reference,
        period: payout.period_label,
        paidAt: payout.paid_at,
      })),
      totals: {
        units: live.reduce((sum, sale) => sum + sale.quantity - sale.refunded_quantity, 0),
        netSales: roundCents(live.reduce((sum, sale) => sum + Number(sale.net_sales) - Number(sale.refunded_amount), 0)),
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
