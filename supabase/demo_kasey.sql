-- Sample creator-portal data for creator 'kasey', so you can see how the
-- portal looks. Run in Supabase > SQL Editor. Safe to run more than once.
-- Every fake row is marked with 'demo-' so it can be removed (see bottom).

-- 1. $2.00 royalty per pin for kasey
update public.creators set royalty_per_pin = 2.00 where creator_id = 'kasey';

-- 2. Kasey's pin = the live Apple Character Pin, with its picture
select public.assign_creator_pin(
  'kasey',
  '9328958701730',
  'p004',
  'Apple Character Pin',
  'https://powncepins.netlify.app/assets/pins/apple.png'
);

-- 3. Fake sales: 12 pins over the last month, 1 refunded -> 11 sold, $22.00 royalties
delete from public.creator_sales where creator_id = 'kasey' and shopify_order_id like 'demo-%';

insert into public.creator_sales (
  creator_id, shopify_order_id, order_name, shopify_line_item_id, shopify_product_id, pin_title,
  quantity, unit_price, discount, net_sales, refunded_quantity, refunded_amount,
  royalty_per_pin, royalty_amount, is_preorder, is_test, ordered_at
)
select 'kasey', 'demo-' || n, '#D' || n, 'demo-line-' || n, '9328958701730', 'Apple Character Pin',
       qty, 20, 0, qty * 20, refunded, refunded * 20,
       2.00, 2.00 * (qty - refunded), true, false, now() - (days || ' days')::interval
from (values
  (1001, 2, 0, 25),
  (1002, 1, 0, 18),
  (1003, 3, 0, 12),
  (1004, 1, 1, 9),   -- refunded
  (1005, 4, 0, 5),
  (1006, 1, 0, 1)
) as demo(n, qty, refunded, days);

-- 4. A fake $10.00 payout -> balance owed shows $12.00
delete from public.creator_payouts where creator_id = 'kasey' and reference like 'DEMO-%';
insert into public.creator_payouts (creator_id, amount, method, reference, period_label, paid_at)
values ('kasey', 10.00, 'paypal', 'DEMO-PAYOUT-1', 'October 2026', now() - interval '14 days');

-- 5. Check: kasey must be linked to the account you sign in with.
--    If login_email is empty, see the note in the chat / setup guide.
select c.creator_id, c.royalty_per_pin, u.email as login_email,
       (select count(*) from public.creator_pins p where p.creator_id = c.creator_id) as pins,
       (select sum(quantity - refunded_quantity) from public.creator_sales s where s.creator_id = c.creator_id and not s.is_test) as pins_sold,
       (select sum(royalty_amount) from public.creator_sales s where s.creator_id = c.creator_id and not s.is_test) as royalties
from public.creators c
left join auth.users u on u.id = c.user_id
where c.creator_id = 'kasey';


-- ---------------------------------------------------------------------------
-- CLEANUP: when you're done looking, run just these lines to remove the fakes
-- (keeps kasey's pin link and $ per pin):
--
-- delete from public.creator_sales   where creator_id = 'kasey' and shopify_order_id like 'demo-%';
-- delete from public.creator_payouts where creator_id = 'kasey' and reference like 'DEMO-%';
-- ---------------------------------------------------------------------------
