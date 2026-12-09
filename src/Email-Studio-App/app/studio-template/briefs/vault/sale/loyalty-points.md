# Loyalty points

Category: Sale
Use when: you show a customer's loyalty points balance and the rewards they can redeem

## Angles

- **Your balance:** lead with their number. "You have 640 points, {{ first_name|default:'there' }}"
- **What it buys:** turn points into products. "That's a free bag of beans"
- **Expiring soon:** points with a date. "120 points expire on 31/01"
- **Almost there:** the next reward. "60 points from a free grinder"
- **Earn double:** a points boost. "Double points on every order this week"

## Blocks that work

- **Hero** with the points balance as the big number
- **Rewards ladder**: 3 to 4 rewards with the points each costs
- **Expiry note** if points run out soon
- **Product grid** to spend or earn points on

## The brief

```brief
# Studio brief

Email: Loyalty · points balance
Send date: 20/01/2027 09:00
Audience: Loyalty members with 300+ points
Goal: Get members to redeem points and order again
Language: English
Sender: Sam from Fernhill Coffee
Offer: Double points on every order · 20/01 to 27/01
Template: none

Subject: You've got {{ person.points }} points waiting
Preview: Enough for a free bag of beans, and double points this week

## Hero

Design note: Big number on a warm background, a coffee bag beside it
Eyebrow: Fernhill Rewards
Headline: You have {{ person.points }} points
Subheadline: And this week every order earns double
CTA: Use my points → https://fernhill.example/pages/rewards

## Block 1 · What your points buy

Design note: Four reward cards in a row, each with an image and the points
Reward 1: 250 points · free espresso cup
Reward 2: 500 points · free 250 g bag of beans
Reward 3: 800 points · free ceramic pour-over
Reward 4: 1,200 points · free burr grinder

## Block 2 · Heads up

Design note: Small bordered note
Text: Points earned more than 12 months ago expire on 31/01.

## Products

Layout: 1 x 3 row, titled "Earn double on"
https://fernhill.example/products/house-espresso-blend
https://fernhill.example/products/ethiopia-yirgacheffe
https://fernhill.example/products/ceramic-pour-over

## Closing

Text: Double points end on 27/01.
CTA: Shop and earn double → https://fernhill.example/collections/all
```
