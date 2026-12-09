# Replenishment

Category: Flow
Use when: a customer is about to run out of a consumable, based on when they bought it

## Angles

- **Running low?:** time it to the bag running out. "Your beans are about to run out"
- **Never run dry:** move them to a subscription. "Subscribe and it shows up before you run out"
- **One-click reorder:** the same order again. "Same beans, same grind, one click"
- **Try something new:** a fresh roast alongside the usual. "Same as always, or try this month's roast?"
- **Freshness:** why reordering now matters. "Roasted on Monday, at your door on Wednesday"

## Blocks that work

- **Hero** with a "time to restock" headline and a reorder CTA
- **Reorder block** with the last product bought
- **Subscription pitch** with the saving and the flexibility
- **Product suggestion** of one new roast

## The brief

```brief
# Studio brief

Email: Replenishment · time to restock
Flow: Replenishment, email 1 of 2
Trigger: 21 days after buying a 500 g bag, no new order
Send date: when the flow is live
Audience: One-off buyers, not subscribers
Goal: Reorder or switch to a subscription
Language: English
Sender: Fernhill Coffee
Offer: 10% off every delivery when you subscribe
Template: none

Subject: Your beans are almost gone
Preview: Reorder in one click, or subscribe and save 10%

## Hero

Design note: Almost empty bag next to a fresh one, morning kitchen light
Eyebrow: Time to restock
Headline: Running low?
Subheadline: Hi {{ first_name|default:'there' }}, a 500 g bag lasts about three weeks. Yours is nearly done.
CTA: Reorder my beans → https://fernhill.example/products/house-blend-500g

## Products

Layout: Dynamic last ordered product with photo and price
https://fernhill.example/products/house-blend-500g

## Block 1 · Never run out

Design note: Card with a soft green background
Title: Subscribe and save 10%
Text: Every 2, 3 or 4 weeks. Skip, pause or cancel anytime.
CTA: Start my subscription → https://fernhill.example/pages/subscribe

## Block 2 · Try this month's roast

Design note: One product with tasting notes
Title: Huila, Colombia
Text: Red apple, caramel, cocoa. Roasted on Monday.
CTA: Add it to my order → https://fernhill.example/products/huila-colombia
```
