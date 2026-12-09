# Review request

Category: Flow
Use when: about a week after delivery, to ask for a rating or review of what they bought

## Angles

- **How did we do?:** short and direct. "Quick question: how are you liking it?"
- **Help the next person:** reviews help others choose. "Your review helps another parent pick the right size"
- **Takes 30 seconds:** lower the effort. "One tap for the stars, one line if you like"
- **Thank-you reward:** a small thank-you for writing one. "Leave a review, get €5 off your next book"
- **Photo bonus:** ask for a picture. "Bonus points for a photo of the bedtime reading"

## Blocks that work

- **Hero** with a friendly question
- **Product block** with the item they bought
- **Star row** with 5 tappable stars
- **Reward line** with the thank-you offer
- **One existing review** as an example

## The brief

```brief
# Studio brief

Email: Review request · how did we do
Flow: Post-purchase, email 3 of 3
Trigger: 7 days after delivery
Send date: when the flow is live
Audience: Customers whose order was delivered a week ago
Goal: Get a star rating and a written review
Language: English
Sender: Mia from Little Owl Books
Offer: €5 off the next order after leaving a review
Template: none

Subject: How are the bedtime stories going?
Preview: 30 seconds and a few stars, and a €5 thank-you from us

## Hero

Design note: Child reading in bed with a torch, cosy and warm
Eyebrow: Quick question
Headline: How are you liking it?
Subheadline: Hi {{ first_name|default:'there' }}, your books arrived a week ago. We'd love to know what you think.

## Products

Layout: Dynamic ordered item with photo and title
https://littleowl.example/products/the-owl-who-couldnt-sleep

## Block 1 · Rate it

Design note: Five large tappable stars, each linking to the review form
Title: Tap a star to start
CTA: Write my review → https://littleowl.example/pages/review

## Block 2 · A thank-you

Text: Leave a review and we'll send you €5 off your next order. A photo of the reading nook is extra welcome.

## Block 3 · What other parents say

Text: "My daughter asks for it every night. We've read it 40 times and she still laughs." Pieter, 5 stars

## Closing

Text: Thank you for reading with us. Mia and the Little Owl team
```
