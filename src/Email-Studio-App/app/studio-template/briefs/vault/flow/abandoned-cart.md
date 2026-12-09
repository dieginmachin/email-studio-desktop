# Abandoned cart

Category: Flow
Use when: someone added items to the cart and left without starting checkout

## Angles

- **You left something:** simple and friendly. "Still thinking it over?"
- **Saved for you:** the cart is waiting. "We've kept your cart just as you left it"
- **Reassurance:** remove the doubt that stopped them. "Free returns for 30 days, no questions"
- **Social proof:** a review of the exact item. "4.9 stars: 'Worth every euro'"
- **Help is here:** offer a human. "Questions about sizing? Just reply to this email"

## Blocks that work

- **Hero** with a short, friendly headline
- **Cart item block** with the product photo, name, size and price
- **Reassurance row** (free returns, delivery time, guarantee)
- **One review** of the item
- **CTA** back to the cart

## The brief

```brief
# Studio brief

Email: Abandoned cart · reminder 1
Flow: Abandoned cart, email 1 of 2
Trigger: Added to cart, no checkout started after 1 hour
Send date: when the flow is live
Audience: Anyone who left items in the cart
Goal: Bring them back to finish the order
Language: English
Sender: Northwind
Template: none

Subject: You left something behind
Preview: Your cart is saved, and returns are free for 30 days

## Hero

Design note: Clean background, the cart item is the star
Headline: Still thinking it over?
Subheadline: Hi {{ first_name|default:'there' }}, we've saved your cart just as you left it
CTA: Back to my cart → https://northwind.example/cart

## Products

Layout: Dynamic cart item, large photo with name, size and price
https://northwind.example/products/wool-coat

## Block 1 · Why it's safe to order

Design note: Three icons in a row
Title: Free returns
Text: 30 days to change your mind
Title 2: Fast delivery
Text 2: At your door in 1–2 days
Title 3: 2-year guarantee
Text 3: We repair or replace it

## Block 2 · What customers say

Text: "Warm without the bulk, and it still looks new after three winters." Johanna, 5 stars

## Closing

Text: Not sure about the size? Reply to this email and our team will help.
CTA: Finish my order → https://northwind.example/cart
```
