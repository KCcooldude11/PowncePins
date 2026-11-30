# Creator portal setup

Creators get an invite link by email, create an account, and then sign in at
`https://powncepins.netlify.app/creator-portal.html` to see:

- **Overview**: pins sold, estimated royalties earned, each pin's totals, and an FAQ
- **Payouts**: balance owed and payout history
- **Payment settings**: PayPal email (changing it needs their password again; every change is logged), tax form status

Creators never see individual orders or customer details.

The FAQ answer's email address lives in `creator-portal.html` (search for `placeholder@gmail.com`).

## How it fits together

| Piece | What it does |
| --- | --- |
| `supabase/creator_portal.sql` | Tables, plus admin helpers you run in SQL |
| `netlify/functions/shopify-webhook.ts` | Records each paid order line for a creator's pin, and refunds |
| `netlify/functions/creator-summary.ts` | Data for the portal (`/api/creator/summary`) |
| `netlify/functions/creator-invite.ts` | Checks and claims invite links (`/api/creator/invite`) |
| `netlify/functions/creator-settings.ts` | Saves the PayPal email (`/api/creator/settings`) |
| `creator-portal.html` / `.js` | The portal |
| `creator-join.html` / `.js` | Invite page |

Royalty = a dollar amount per pin × (pins sold − pins refunded). Discounts
don't change it. Tax, shipping and the separate shipment fee are never
included. Test orders are recorded but never counted.

## One-time setup

### 1. Database (Supabase)
Supabase dashboard → **SQL Editor** → paste all of `supabase/creator_portal.sql` → **Run**.
It's safe to run again, and you need to re-run it whenever this file changes
(for example the switch to dollars per pin).

### 2. Sign-in redirect URLs (Supabase)
**Authentication → URL Configuration → Redirect URLs**, add:

- `https://powncepins.netlify.app/creator-join.html**`
- `https://powncepins.netlify.app/creator-portal.html**`

(Needed for email confirmation, password reset and Google sign-in to come back to the right page.)

### 3. Netlify environment variables
Site configuration → **Environment variables**. These must exist:

- `SUPABASE_URL`: `https://hszukdjgqrjkbuxcjbud.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase → Project Settings → API keys → the **service_role / secret** key. Mark it secret and never put it in front-end code.
- `SHOPIFY_WEBHOOK_SECRET`: from step 4.

### 4. Shopify webhooks
Shopify admin → **Settings → Notifications → Webhooks** → **Create webhook**, twice:

| Event | Format | URL |
| --- | --- | --- |
| Order payment | JSON | `https://powncepins.netlify.app/api/shopify/webhook` |
| Refund create | JSON | `https://powncepins.netlify.app/api/shopify/webhook` |

Use the newest API version offered. Under the webhook list Shopify shows
"Your webhooks will be signed with …". Copy that value into Netlify as
`SHOPIFY_WEBHOOK_SECRET`, then redeploy the site (Deploys → Trigger deploy).

Orders placed before the webhooks existed aren't recorded.

## Everyday admin (Supabase SQL Editor)

### Invite a creator
```sql
select public.create_creator_invite('rachel', 'Rachel', 'rachel@example.com', 2.00);
```
- `'rachel'`: a short id you choose (lowercase, no spaces)
- `2.00`: their royalty in dollars per pin sold. Leave it out to keep their current amount.

To change a creator's amount later (only affects future sales):
```sql
update public.creators set royalty_per_pin = 2.50 where creator_id = 'rachel';
```

It returns a link. Email it to the creator. It works once and expires in 14
days; running it again makes a fresh link and cancels the old one.

### Connect their pins
```sql
select public.assign_creator_pin('rachel', '10426170474658', 'p003', 'Salem Character Pin',
  'https://powncepins.netlify.app/assets/pins/salem.png');
```
Add a 6th value (e.g. `3.00`) to pay a different dollar amount for that one pin.

Current Shopify product ids:

| Pin | Site id | Shopify product id |
| --- | --- | --- |
| Orange Character Pin | p001 | 10426121224354 |
| Salem Character Pin | p003 | 10426170474658 |
| Apple Character Pin | p004 | 9328958701730 |
| Apple #001 | p005 | 10426172735650 |
| Inuu #002 | p006 | 10426172801186 |

### Record a payout after paying them in PayPal
```sql
select public.record_creator_payout('rachel', 42.50, 'PAYPAL-TRANSACTION-ID', 'December 2026');
```

### Mark their tax form received / verified
```sql
update public.creators set tax_form_status = 'verified' where creator_id = 'rachel';
```
(`missing`, `received` or `verified`.) Keep the W-9 / W-8 file itself somewhere
private, not in Supabase.

### What each creator is owed
```sql
select c.creator_id, c.name, c.paypal_email, c.tax_form_status,
       coalesce(s.earned, 0) as earned, coalesce(p.paid, 0) as paid,
       coalesce(s.earned, 0) - coalesce(p.paid, 0) as balance
from public.creators c
left join (select creator_id, sum(royalty_amount) as earned from public.creator_sales
           where not is_test group by creator_id) s using (creator_id)
left join (select creator_id, sum(amount) as paid from public.creator_payouts
           group by creator_id) p using (creator_id)
order by balance desc;
```

### Who changed their PayPal email recently
```sql
select * from public.creator_settings_log order by changed_at desc limit 20;
```
If a change looks suspicious, contact the creator before paying.

## Payout schedule text
The Payouts tab says royalties are paid monthly once the balance reaches $10.
Change `PAYOUT_SCHEDULE` at the top of `creator-portal.js` to match your
creator agreement.
