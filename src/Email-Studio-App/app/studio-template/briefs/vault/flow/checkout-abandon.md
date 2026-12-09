# Checkout abandon

Category: Flow
Use when: someone started checkout and didn't finish, usually 30 minutes later

## Angles

- **Almost there:** they were one step away. "You're one click from done"
- **Something went wrong?:** assume a hiccup, not a no. "Did the payment page give you trouble?"
- **Delivery date:** make it concrete. "Order now, wear it on Friday"
- **Payment options:** remove the payment barrier. "Pay by card, PayPal or in 3 parts"
- **Talk to us:** a person behind the brand. "Reply and Tom from our team will sort it"

## Blocks that work

- **Hero** with a short "almost done" headline and a big CTA
- **Order summary** with the items and the total
- **Delivery and payment row** with icons
- **Help line** with a reply or chat option

## The brief

```brief
# Studio brief

Email: Checkout abandon · reminder
Flow: Checkout abandon, email 1 of 1
Trigger: Started checkout, no order after 30 minutes
Send date: when the flow is live
Audience: Anyone who reached checkout without paying
Goal: Finish the order
Language: English
Sender: Tom from Northwind
Template: none

Subject: You're one step away
Preview: Your order is ready to go: finish it and it ships today

## Hero

Design note: Minimal, white background, big black button
Eyebrow: Almost done
Headline: One click from your order
Subheadline: Hi {{ first_name|default:'there' }}, your details are saved. Finish now and it ships today.
CTA: Finish checkout → https://northwind.example/checkout

## Products

Layout: Dynamic order summary with items, sizes and total
https://northwind.example/products/denim-straight
https://northwind.example/products/linen-shirt

## Block 1 · Delivery and payment

Design note: Two rows of small icons
Title: Delivered in 1–2 days
Text: Free shipping over €50
Title 2: Pay your way
Text 2: Card, PayPal, Apple Pay or 3 interest-free parts

## Body

Text: If something went wrong on the payment page, just reply to this email. I read every one and I'll help you finish your order.
Text 2: Tom, customer care

## Closing

CTA: Complete my order → https://northwind.example/checkout

## Footer extras

USPs: Free returns · Secure payment · 2-year guarantee
```
