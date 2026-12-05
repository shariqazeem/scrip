---
name: scrip-ui
description: The Scrip design system since the flagship identity of 1 December 2026, "The Slice" running a market. Invoke before building or editing ANY user-facing surface — the front door and the start, your savings, the Market, receipts and their share cards, every payment, pay in stock, the launchpad, the public pages, /proof, docs, the shell, icons and OG images. Carries the token contract (plum, cut, blush, mist, white; Archivo only), the mark and the slice rule, the words, the page patterns, and the rules that keep every page one system.
---

# Scrip UI — The Slice

**Since 2026-12-01 (the flagship run; the decision is `~/projects/scrip-launch/design/FLAGSHIP.md`,
the kit is `~/projects/scrip-launch/design/flagship/kit/`).** A payment is a slab. Scrip makes one
leaning cut, and the slice slides up the cut and becomes stock. That one drawing is the mark, the
main button, the motion, every receipt and every post. The app around it reads like a market: the
wallet is a price table with a column that is yours.

The retired look (cream paper, document blue, Instrument Sans, IBM Plex Mono, Fraunces, the
perforated paper stub, the slice S, rounded white cards with shadows, the exchange-floor metaphor)
must not come back in any surface. `/proof` keeps machine words, in the same system.

## The words

| In code | On a consumer surface | On `/proof` and in Proof drawers |
| --- | --- | --- |
| `Book` (a person's) | **your savings**; "your savings record" when the account must be named | register |
| `Book` (`kind = Org`) | the organisation's **page** | page |
| the rule, `enable_rule` | **every payment**; "Save 10% of every payment" | the rule |
| a sweep | **saved**, "an automatic save" | sweep |
| the delegate allowance | **limit**: "Scrip can move at most $200" | allowance |
| `revoke`, pause | **stop** ("Saving 10% · Stop") | revoke |
| the float | **prepaid saves** | float |
| a handle | **name, optional** | handle |
| SPYx, NVDAx | **S&P 500, Nvidia**; ticker and issuer in small type (`lib/save/names.ts`, the catalogue) | the symbol |
| keeper, crank, permissionless, tip, relayer | **never, anywhere a person or a judge reads**. "Scrip saves it", "saved automatically", "Scrip's servers" where the actor must be named | never either |
| `Receipt` when drawn | a **receipt**; its picture is the payment's slab with its slice | a receipt |
| a Plan's match | **Added by @name** (a Blush slice) | match |
| `Payout` kind Settle / Sponsor | **pay** / **gift** | pay / gift |
| send | **pay in stock** | pay in stock |

Never "token" as a pitch word, never "yield", "projected", "guaranteed", "passive income",
"moon". A hand-paid amount is never a "match". xStocks are never "shares" and a price is never
"a share": say "per QQQx". "Verified" belongs only to the price the program checked, never to a
fill. A start's first save is "16 s after saving was turned on", never "after the payment landed".
A display price (Jupiter) is never presented as the settlement price (Pyth).

## Non-negotiable rules

1. **`src/styles/tokens.css` is the only place a value is defined.** A per-surface stylesheet may
   alias (`--line: var(--border)`); it never redeclares a palette value or writes a raw hex.
   Icons, share cards and the manifest, which CSS can't reach, read `lib/brand/palette.ts`, held
   to tokens.css by `palette.test.ts`.
2. **No Tailwind utility classes, ever.** Real CSS in a per-surface file, prefixed `sp-`.
3. **Two brand colours, each with one job.** `--plum` is the payment and every word, and fills
   every primary button. `--cut` is the slice and the selected state (plum text on it). `--blush`
   is stock someone else added. `--mist` is a quiet panel. White is the ground. **`--cut` is a
   fill only: never text or a hairline on white (2.0:1).** Plum is never lightened into a purple.
4. **Green and red mean money,** always beside ▲ / ▼ or a sign: `--ok` received, settled, up;
   `--err` failed, refused, down. `--warn` (calm plum-grey) is waiting, held, paused. None is
   decoration. `--gold` is the GOLD chip only.
5. **One family, Archivo.** Words at width 100, weights 500–700. Figures, headlines and the
   wordmark at width 125 (`font-stretch: var(--stretch-wide)`), weight 800, tracking about −0.04em.
   Labels: 11 px, 700, uppercase, tracking 0.12em. Tabular figures everywhere (global).
   `--font-code` (system mono) only for a hash or an address someone must read character by character.
6. **Dollars first.** "$0.60 of Nasdaq 100" is the figure, at `--fs-figure`; the units
   (0.0008 QQQx) sit small beneath. Never a fraction of a unit as the headline.
7. **Hard corners, no shadows, no gradients, no glass.** Radius 0 (the radius tokens are 0); lines
   1.5 px; a floating layer is outlined in plum (`--shadow-float`). Stock logos are square tiles.
8. **One angle.** The only diagonal anywhere is the cut, leaning 1 across for every 5 up. Nothing
   else is skewed, rotated or slanted.
9. **No emoji, no money clichés.** No piggy banks, coins, rockets, rising curves or upward arrows
   as icons. Lucide line icons only where words can't do it, `size={16}`, `strokeWidth={2}`.
10. **Never render a number that chain state or a stored receipt cannot confirm.** An empty feed
    is an honest waiting state in words; a worked example is stamped EXAMPLE.
11. **Server-first.** React Server Components by default; `"use client"` only at interactive leaves.
12. **One moment per screen,** about 20 words, one primary button that says what happens. Details
    live behind "How it works"; machine words behind "See the proof".
13. **Per-row disclosure, never a banner,** one compact line per stock (`disclosure()` in
    `lib/save/catalogue.ts`). "Stocks go down as well as up" sits under every total.
14. **Trust line above every signature:** "Scrip can move at most $200, only into stock. Stop any time."
15. **Targets at least 44 × 44 px,** a 24 px phone gutter, and nothing jumps as it loads.

## Token quick reference

```
palette   --plum #2e0f33  --plum-deep #1c0720  --cut #ffa06a  --blush #ffd9c2  --mist #f4eff4  --paper #fff
text      --ink (plum)  --ink-muted #6b5670  --ink-faint #8e7f91
brand     --accent (plum)  --accent-strong (plum-deep)  --accent-soft (mist)  --accent-ink #fff
select    --select (cut)  --select-ink (plum)
money     --ok #0a7a3c  --err #d92d20  --warn (ink-muted)  + *-soft and *-border
inverse   --surface-inverse (plum)  --ink-inverse #fff  --ink-inverse-muted #c9b9cc  --accent-inverse (cut)
type      Archivo; --stretch-wide 125%  --stretch-text 100%  --fs-figure  --fs-figure-sm  --fs-display/h1/h2/lead/body/small/caption
space     --s-1..--s-12, 8pt rhythm;  --measure 720px;  --measure-wide 1040px
corners   --r-* = 0          shadows: none          --shadow-float = a plum outline
motion    --dur-1 120ms (the cut drops)  --dur-2 240ms (the slice slides up and locks)  no bounce
```

## The mark and the slice rule

- `lib/brand/slice.ts` is the rule: `cut({ rate, extras })` returns the slab and its slices as
  polygons; pure, deterministic, held by `slice.test.ts`. The public mark (`MARK`) is cut at 30%,
  kerf 6, slid 25 (a 140 × 100 slab); below 64 px the kerf is 8 (`MARK_SMALL`). A person's own mark
  and every receipt use the true rate.
- `components/brand/scrip-mark.tsx` (`<ScripMark size rate>`): the slab takes the text colour (plum
  on white, white on plum), the slice is always `--cut`, extras `--blush`.
- `components/brand/wordmark.tsx` (`<Wordmark>`): the lockup as outlines, "scrip" lowercase.
- `components/brand/mark-image.tsx` (`<MarkImage>`): the same, with literal colours, for next/og.
- Grounds: on white, plum slab and cut slice; on plum, white slab and cut slice (the favicon, the
  app icon, the X avatar); on cut, plum slab and white slice, poster size only.
- A receipt draws its own slab: the slice is its rate; a Plan's match and a launch's fees are Blush
  slices, each one step further up the cut; waiting for a verified price is a dashed slice, not slid.

## Page patterns

| Surface | Pattern |
| --- | --- |
| `/` | The start, opening on a payment: "+$250, your last payment" (EXAMPLE until the wallet is known), "Save how much of every payment?" 5 / 10 / 20 with the cut moving on the slab, "$25 goes into Tesla" with the stock's Market row, the trust line, one mark-shaped button. Then a real receipt, the Market teaser, launches, teams |
| `/app` | **Your savings.** Header strip "Saving 10% · Nasdaq 100 · Stop". The total in dollars, "Stocks go down as well as up" beneath. The last payment as its slab and slices. **Arrived**: dated arrivals (saved, Added by, from a launch) and one calm waiting line with a time. **Yours**: the table (logo tile, real name, price today ▲/▼, your dollars in the filled cell, units small) |
| `/app/save` (**Market**) | Every stock as a quiet price table with search; your Yours cells; save once or make it your every-payment stock |
| `/app/rule` (**Every payment**) | Not saving yet: the start. Saving: the rate on the slab, the stock, limits folded, Stop |
| `/receipt/[sig]` | Logo and "$0.60 of Nasdaq 100" as the headline, units small; the payment's own slab; the strip Paid in · Slice · Later; Added by (or "No Plan on this save"); held at 7 and 30 days; price checked (verified) and filled (per QQQx); one disclosure line; Share and "See the proof" |
| `/curve` | The launchpad: the pitch with ONE trading fee drawn as a slab and the savers' slice, beside the stocks and "Launch a token" on mist. Then every launch as the same card (`app/curve/card.tsx`): its launcher's picture, or its symbol's letter on a plum tile over the cut's band (`LaunchPicture`, never the stock's logo); symbol, name, "priced in" with the stock's tile; the launcher's words clamped to two lines; how far along its curve as a plum bar on mist; trades; date. Cards with their own picture first (`logoFirst`), each group newest first; the last card is the dashed slot where yours goes. No launch is ever a bare link |
| `/app/org` | Pay in stock: each person a slab with their slice and the reason |
| `/proof` | The machine, in the open, in the same system |
| marketing pages | `SiteFrame`; facts as ruled rows; one moment per section |

## The shell

On a phone, the bottom bar: **Savings · Market · Every payment (centre, the mark) · Receipts ·
More** (Launchpad, Teams, Proof, Docs, Settings). On a computer, the rail carries the same
destinations. `/pay`, `/receipt`, `/claim`, `/@handle`, `/run`, `/grant` and `/docs` are
unshelled: the visitor is not the owner. **⌘K** opens everywhere.

## Motion

The cut drops in 120 ms; the slice slides up the cut in 240 ms and locks; then stillness. No
bounce, no fade-ups of text. Under reduced motion the slice is simply there. `<Reveal>` stays a
scroll check, not an IntersectionObserver; whatever is hidden by default must be revealed by
something that cannot fail to run.

## Every state, designed

| State | What Scrip does |
| --- | --- |
| Loading | The real layout with ruled bars; never a spinner, never a bar that reads as a figure |
| Empty | What will fill it, in words; never a sample row, never a zero standing in for unknown |
| Waiting | One calm line with a time; the slice dashed until it lands |
| In flight | One toast with the button's own words; settled links the object |
| Success | The object appearing: the slice slides up and locks. Never a green banner |
| Error | What happened and the one action that might work |

## Before you finish a surface

- every colour is a token or an alias; the cut is never text on white
- dollars lead, units small; figures wide and tabular
- hard corners, no shadows; the only diagonal is the cut
- an empty state is honest and designed
- it holds at 375px, 768px and 1440px; nothing runs under the bottom bar
- keyboard focus visible in plum; AA contrast; reduced motion respected
- every button says what happens, and the confirmation uses the same word
