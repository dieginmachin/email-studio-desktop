# {{BRAND}}: brand rules

Written by the **learn** job (library digest + rules sweep) and kept current by every run. Each rule says who set it
and when. A soft rule that the client repeats becomes hard. A person can edit this file in the app (Brands → {{BRAND}}).

## Hard rules (block export)
- Brief copy only; the website is the source for product names, prices and photos.
- Reshuffle only: no new elements.
- The footer is never touched.
- Dark or black bodies only for sale periods (Black Friday / Cyber Monday) and only when a past sale set used them.
  Every other email ends on the brand's light grounds.

## Soft rules (warn)
- (none yet: the rules sweep adds them from proofing notes and comments)

## Tokens (observed in approved emails)
- Colours: (digest fills this in: grounds, ink, accents with how often each was used)
- Type: (families, weights and sizes per role: hero, section title, product title, body, button)
- Buttons: (brief CTA style vs per-product style)
- Row padding: (typical)

## Concepts to remix (from the brand's campaigns and ads)
- (digest fills this in: the visual ideas this brand already uses, each with the email or ad it came from, e.g.
  "numbered step pills, from <ad>". The build picks one per email.)

## Openings used lately
- (the top of each recent send: logo row + image, full-bleed photo with logo, announcement bar + hero… The build picks
  one that wasn't just used.)

## Links
- Required link parameters: (e.g. every link carries `?vip=…` for a VIP send; none if the brand has none)

## Row families and rotation reality
- (digest fills this in: the row families this brand uses, the usual hero, what counts as "fresh")

## Imagery
- Flats: (how this brand shows flats: tile, ground, crop)
- Model shots: full garment or product visible, no text over the product unless the brand does that.
- AI images (when the brief describes a picture no photo shows): (light, palette, people, setting, crop the brand's lifestyle photos use). Turn them off with `images.ai: false` in brand.json.

## Special sends
- STORE twin: (if the brand sends an in-store version: which rows it drops)
- Sale sets: keep one theme across the set; vary hero and module per send, using last year's set as the precedent.
