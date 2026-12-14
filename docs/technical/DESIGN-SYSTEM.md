# Design System

Status: implemented. Tokens: `src/index.css`. Components: `src/ui/`. Implements the direction in `docs/finance-sandbox/05-UX-UI-and-Accessibility.md`.

## 1. Concept: security paper

The visual language borrows from the material finance already uses to say "this is a document of value": banknote and cheque paper. Cool paper ground, deep intaglio-blue ink, fine guilloché linework, and a rubber "specimen" stamp. The stamp is the important part: banknote printers overprint *SPECIMEN* on non-negotiable samples, which is exactly what every balance here is. So the simulated label is not a disclaimer bolted on; it is the brand's signature mark.

Boldness is spent in one place: the net-worth statement on the dashboard (serif figure, guilloché rosette, specimen stamp, dotted statement lines). Everything else is quiet: hairline rules, plain panels, restrained colour.

## 2. Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#F3F5F2` | `#0F1A1F` | Page ground |
| `--surface` | `#FFFFFF` | `#15232A` | Panels |
| `--surface-sunken` | `#E9EEEA` | `#0C1519` | Insets, examples |
| `--rule` / `--rule-strong` | `#D5DDD8` / `#B6C2BB` | `#26383F` / `#3A4F57` | Borders |
| `--ink` | `#18242B` | `#E6EDE9` | Text |
| `--ink-muted` | `#4F5F66` | `#A9B8B4` | Secondary text (≥ 4.5:1 on surfaces) |
| `--primary` | `#1B4F72` | `#8CC0E6` | Intaglio blue: actions, links, focus |
| `--stamp` | `#6B3FA0` | `#C3AEF0` | Reserved for "Simulated" / challenge labels and achievements |
| `--positive` / `--negative` / `--warning` | `#1E7A4F` / `#B42318` / `#A15C07` | `#5FCF97` / `#FF8A7E` / `#F0B45A` | Status, always paired with a sign, word or icon |

Dark mode ("night ledger") is a separately chosen palette, not an inversion. Both themes pass axe colour-contrast checks in the Playwright suite.

Money colours: inflows show `+` and positive colour; outflows show `−` and negative colour; amounts owed are labelled "owed" rather than shown as negative numbers in account lists.

## 3. Typography

- **Source Serif 4** (variable) for page titles, section display and large figures: the engraved-statement voice.
- **IBM Plex Sans** (400/500/600) for interface text. All numbers use `.num` (tabular, lining figures) so columns align.
- Scale (ratio 1.2): 11, 12, 14, 16, 19.2, 23, 27.6, 33.2, 39.8, 47.8 px.
- Lesson prose is serif at 17px / 1.7 line height and capped near 70 characters.
- Sentence case everywhere. No all-caps labels, no monospace data labels.
- Text size can be raised to 112.5% or 125% in Settings (rem-based layout scales with it).

## 4. Shape, space and elevation

- Radius hierarchy: panels 10px, controls 6px, chips fully rounded. Different radii signal different kinds of object.
- Spacing on a 4px grid; panels use 20–24px padding.
- Elevation by border first. Shadow (`--shadow-raised`) only for floating layers: dialogs, toasts, tooltips.
- Minimum target size 24×24 (WCAG 2.2), most controls 36–44px tall.

## 5. Motion

| Token | Use |
|---|---|
| `enter` 240ms ease-out | Dialogs, revealed explanations |
| `stamp` 420ms | The specimen stamp pressing onto a passing result |
| `flash` 1200ms | Highlighting the row a just-posted transaction created |

Motion only answers an action or marks one moment. `prefers-reduced-motion` and the Settings motion preference (`data-motion` on `<html>`) reduce all animation to instant changes.

## 6. Components (`src/ui/`)

| Component | Notes |
|---|---|
| `Button`, `ButtonLink` | primary, secondary, ghost, danger; sm/md; loading state sets `aria-busy` |
| `TextField`, `MoneyField`, `SelectField`, `TextAreaField`, `RadioGroup`, `FieldShell` | Visible labels, hints and errors linked with `aria-describedby`, `aria-invalid` |
| `Dialog` | Native `<dialog>`: focus trapped, Escape closes, focus returns to the opener |
| `Toast` | Polite live region; success/info/error |
| `PageHeader`, `Section`, `Callout`, `Badge`, `EmptyState`, `DetailList` | Layout primitives |
| `Meter` | `role="meter"` with a text value |
| `Steps` | Exercise progress; labels collapse to "Step n of 6" on small screens |
| `Explain` | Inline What / Why / How / What can go wrong / Try it disclosure |
| `SpecimenStamp`, `SimulatedTag`, `ChallengeTag` | Required labelling for simulated data |
| `Guilloche` | Decorative SVG rosette (`aria-hidden`) |
| `Money` | Formatting with sign, owed and compact options |
| `finance/AccountCard`, `finance/TransactionList`, `finance/MetricCard` | Banking patterns |
| `charts/GroupedBarChart`, `charts/BalanceLineChart`, `charts/BalanceSheetBar`, `charts/ChartFrame` | See below |

## 7. Charts

- Categorical series in fixed order: light `#257DE0`, `#F47230`, `#00B894`; dark `#338CED`, `#E76624`, `#00A888`. Validated for lightness band, chroma and colour-vision-deficiency separation. Light mode had a contrast warning against the surface, so every chart has a legend, visible value labels where useful, and a **Show as table** toggle.
- One y-axis, zero baseline, recessive gridlines, 4px rounded data ends, 2px gaps between bars.
- Charts draw at the container's real pixel width (`useMeasuredWidth`) so text never scales.
- Hover and keyboard focus reveal exact values (bar groups are focusable; the line chart reads values with arrow keys).
- Each chart carries a title, a text summary for screen readers, and "(simulated)" in the title.

## 8. Accessibility checklist (applied to every page)

Skip link; landmarks (banner, navigation, main, simulation-notice region); one `h1` per page; focus moved to `<main>` on route change and to the step heading in the exercise; visible 3px focus ring; colour never the only signal; forms validate on submit (inline budget amounts on blur) and show errors next to the field; tables have captions and header scopes; no horizontal scrolling at 390px.
