# Unsubscribe confirmation

Category: Flow
Use when: someone has just unsubscribed and should get a short, gracious confirmation

## Angles

- **No hard feelings:** confirm it kindly. "You're unsubscribed. No hard feelings"
- **Done, really:** make clear no more marketing comes. "This is the last marketing email you'll get"
- **Other ways to stay close:** social or a lighter list. "Prefer once a month? Pick that instead"
- **Changed your mind?:** a re-subscribe link in a P.S. "Clicked by accident? One tap to come back"
- **Thanks for the time:** end warmly. "Thanks for reading with us"

## Blocks that work

- **Short headline** that confirms the unsubscribe
- **Text block** of 2 to 3 lines, no sales
- **Preference link** for a lighter frequency
- **P.S.** with the re-subscribe link

## The brief

```brief
# Studio brief

Email: Unsubscribe confirmation
Flow: Unsubscribe, email 1 of 1
Trigger: Unsubscribed from marketing emails
Send date: when the flow is live
Audience: Anyone who just unsubscribed
Goal: Confirm kindly and leave the door open
Language: English
Sender: Fernhill Coffee
Template: none

Subject: You're unsubscribed
Preview: No more marketing emails from us. Thanks for the time together.

## Hero

Design note: Plain, no big photo, just the logo and calm type
Headline: You're unsubscribed
Subheadline: No hard feelings, {{ first_name|default:'friend' }}

## Body

Text: You won't get marketing emails from us anymore. Order and delivery emails will still arrive if you buy from us.
Text 2: If it was just too many emails, you can switch to one a month instead.
CTA: Switch to monthly → https://fernhill.example/pages/email-preferences

## Closing

Text: Thanks for all the cups. We hope your next one is a good one.
Text 2: P.S. Clicked by accident? Come back in one tap, and your favourite House Blend is still here: https://fernhill.example/products/house-blend-500g
CTA: Re-subscribe → https://fernhill.example/pages/subscribe-newsletter
```
