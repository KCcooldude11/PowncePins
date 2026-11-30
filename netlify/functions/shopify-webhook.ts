import { createHmac, timingSafeEqual } from "node:crypto";
import type { Handler } from "@netlify/functions";
import { json, readBody, roundCents, supabaseAdmin } from "../lib/creator";

// POST /api/shopify/webhook — Shopify order webhooks, created in Shopify admin
// (Settings > Notifications > Webhooks) and signed with SHOPIFY_WEBHOOK_SECRET.
//
//   orders/paid     -> one creator_sales row per line item of a creator's pin
//   refunds/create  -> reduces that row's net sales and royalty
//
// Royalties are a flat dollar amount per pin sold (creator_pins.royalty_per_pin,
// else the creator's default), so discounts don't change them and refunded
// pins are taken back out. Only creator pins count: tax, shipping and the
// separate shipment fee never do. Net sales are still recorded for your books.

type LineItem = {
  id: number;
  product_id: number | null;
  title: string;
  quantity: number;
  price: string;
  total_discount?: string;
  discount_allocations?: Array<{ amount: string }>;
  properties?: Array<{ name: string; value: string }>;
};

type Order = {
  id: number;
  name: string;
  test?: boolean;
  processed_at?: string;
  created_at: string;
  line_items: LineItem[];
};

type Refund = {
  id: number;
  order_id: number;
  created_at: string;
  refund_line_items: Array<{
    id: number;
    line_item_id: number;
    quantity: number;
    subtotal: number | string;
    line_item?: { product_id: number | null };
  }>;
};

function verifySignature(rawBody: string, signature: string | undefined, secret: string) {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const received = Buffer.from(signature, "base64");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export const handler: Handler = async (event) => {
  if (event.httpMethod !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = process.env.SHOPIFY_WEBHOOK_SECRET;
  const supabase = supabaseAdmin();
  if (!secret || !supabase) {
    console.error("shopify-webhook: SHOPIFY_WEBHOOK_SECRET or Supabase is not configured");
    return json({ error: "Not configured" }, 503);
  }

  const rawBody = readBody(event);
  const signature = event.headers["x-shopify-hmac-sha256"];
  if (!verifySignature(rawBody, signature, secret)) return json({ error: "Invalid signature" }, 401);

  const topic = event.headers["x-shopify-topic"];
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: "Invalid JSON" }, 400); // retrying won't fix it
  }
  try {
    if (topic === "orders/paid") await recordOrder(payload as Order);
    else if (topic === "refunds/create") await recordRefund(payload as Refund);
    return json({ ok: true });
  } catch (error) {
    // A non-2xx makes Shopify retry the webhook later.
    console.error(`shopify-webhook: ${topic} failed`, error);
    return json({ error: "Failed" }, 500);
  }

  async function recordOrder(order: Order) {
    const productIds = [...new Set(order.line_items.map((line) => String(line.product_id ?? "")).filter(Boolean))];
    if (!productIds.length) return;

    const { data: pins, error } = await supabase!
      .from("creator_pins")
      .select("creator_id, shopify_product_id, title, royalty_per_pin, creators(royalty_per_pin)")
      .in("shopify_product_id", productIds);
    if (error) throw error;
    if (!pins?.length) return;
    const pinByProduct = new Map(pins.map((pin) => [pin.shopify_product_id, pin]));

    const rows = order.line_items.flatMap((line) => {
      const pin = pinByProduct.get(String(line.product_id ?? ""));
      if (!pin || line.quantity <= 0) return [];
      const unitPrice = Number(line.price);
      const discount = line.discount_allocations?.length
        ? line.discount_allocations.reduce((sum, d) => sum + Number(d.amount), 0)
        : Number(line.total_discount || 0);
      const netSales = roundCents(Math.max(0, unitPrice * line.quantity - discount));
      const creatorDefault = (pin.creators as unknown as { royalty_per_pin: number } | null)?.royalty_per_pin ?? 0;
      const perPin = Number(pin.royalty_per_pin ?? creatorDefault);
      return [{
        creator_id: pin.creator_id,
        shopify_order_id: String(order.id),
        order_name: order.name,
        shopify_line_item_id: String(line.id),
        shopify_product_id: pin.shopify_product_id,
        pin_title: pin.title,
        quantity: line.quantity,
        unit_price: unitPrice,
        discount: roundCents(discount),
        net_sales: netSales,
        royalty_per_pin: perPin,
        royalty_amount: roundCents(perPin * line.quantity),
        is_preorder: (line.properties || []).some((p) => p.name === "Preorder"),
        is_test: Boolean(order.test),
        ordered_at: order.processed_at || order.created_at,
      }];
    });
    if (!rows.length) return;

    // Shopify can deliver the same webhook more than once; keep the first copy.
    const { error: insertError } = await supabase!
      .from("creator_sales")
      .upsert(rows, { onConflict: "shopify_line_item_id", ignoreDuplicates: true });
    if (insertError) throw insertError;
  }

  async function recordRefund(refund: Refund) {
    for (const refundLine of refund.refund_line_items || []) {
      const { data: sale, error } = await supabase!
        .from("creator_sales")
        .select("id, quantity, net_sales, royalty_per_pin")
        .eq("shopify_line_item_id", String(refundLine.line_item_id))
        .maybeSingle();
      if (error) throw error;
      if (!sale) {
        // Either not a creator pin, or the refund beat the orders/paid webhook.
        // In the second case fail so Shopify retries once the sale exists.
        const productId = refundLine.line_item?.product_id;
        if (productId != null) {
          const { data: pin, error: pinError } = await supabase!
            .from("creator_pins")
            .select("shopify_product_id")
            .eq("shopify_product_id", String(productId))
            .maybeSingle();
          if (pinError) throw pinError;
          if (pin) throw new Error(`refund for line ${refundLine.line_item_id} arrived before its order; retry`);
        }
        continue;
      }

      const { error: refundError } = await supabase!
        .from("creator_sale_refunds")
        .upsert({
          shopify_refund_line_item_id: String(refundLine.id),
          sale_id: sale.id,
          quantity: refundLine.quantity || 0,
          amount: roundCents(Number(refundLine.subtotal || 0)),
          refunded_at: refund.created_at,
        }, { onConflict: "shopify_refund_line_item_id", ignoreDuplicates: true });
      if (refundError) throw refundError;

      const { data: refunds, error: sumError } = await supabase!
        .from("creator_sale_refunds")
        .select("quantity, amount")
        .eq("sale_id", sale.id);
      if (sumError) throw sumError;

      const refundedQuantity = Math.min(sale.quantity, (refunds || []).reduce((sum, r) => sum + r.quantity, 0));
      const refundedAmount = roundCents(Math.min(
        Number(sale.net_sales),
        (refunds || []).reduce((sum, r) => sum + Number(r.amount), 0),
      ));
      const { error: updateError } = await supabase!
        .from("creator_sales")
        .update({
          refunded_quantity: refundedQuantity,
          refunded_amount: refundedAmount,
          royalty_amount: roundCents(Number(sale.royalty_per_pin ?? 0) * (sale.quantity - refundedQuantity)),
          updated_at: new Date().toISOString(),
        })
        .eq("id", sale.id);
      if (updateError) throw updateError;
    }
  }
};
