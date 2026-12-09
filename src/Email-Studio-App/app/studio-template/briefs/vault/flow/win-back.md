# Win-back

Category: Flow
Use when: a customer hasn't ordered in months and needs a reason to come back

## Angles

- **We miss you:** honest and warm. "It's been a while, and we've missed you"
- **What's new:** show what changed since their last order. "New colours, a new fit, and the coat is back"
- **A reason to return:** a clear incentive. "Here's 15% to welcome you back"
- **Was it us?:** ask for feedback. "If something went wrong, tell us"
- **Last call:** the incentive ends soon. "Your welcome-back code ends Sunday"

## Blocks that work

- **Hero** with a "we miss you" headline and the incentive
- **What's new** grid of 3 to 4 new products
- **Code box** with the code and the end date
- **Feedback line** with a reply prompt

## The brief

```brief
# Studio brief

Email: Win-back · we miss you
Flow: Win-back, email 1 of 2
Trigger: No order in 120 days
Send date: when the flow is live
Audience: Customers whose last order was over 4 months ago
Goal: A new order with the welcome-back code
Language: English
Sender: Ana from Northwind
Offer: 15% off · code COMEBACK15 · valid 10 days
Template: none

Subject: It's been a while, {{ first_name|default:'friend' }}
Preview: Here's 15% off and a look at what's new since you were here

## Hero

Design note: New season campaign photo, two people walking by the sea
Eyebrow: Welcome back
Headline: We've missed you
Subheadline: Here's 15% off to come and see what's new
CTA: See what's new → https://northwind.example/collections/new-in

## Products

Layout: 2 x 2 grid with prices, title "New since your last visit"
https://northwind.example/products/quilted-jacket
https://northwind.example/products/cord-trousers
https://northwind.example/products/rib-knit-sweater
https://northwind.example/products/wool-coat

## Block 1 · Your code

Design note: Bordered box, code in large mono type
Title: COMEBACK15
Text: 15% off everything, valid for 10 days

## Body

Text: And if something went wrong last time, a size, a delivery, anything, just reply. I'd really like to know. Ana

## Closing

CTA: Use my 15% → https://northwind.example/collections/new-in
```
