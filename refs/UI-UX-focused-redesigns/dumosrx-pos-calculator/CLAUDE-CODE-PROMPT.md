# Build the DumosRx POS calculator

Add a small scratch calculator to the POS and the checkout dialog. The designs are in this folder:

- `desktop/` and `mobile/`: `@2x` images of each screen
- `desktop/html/` and `mobile/html/`: the same screens as static HTML, for exact sizes, spacing and colours (the buttons don't work in these files)

The designs are mockups. Match the calculator's layout, copy and behaviour using our existing components, icons and theme tokens. Don't copy the mockup markup. **The product grid, cart and checkout around the calculator are approximations: leave our real ones as they are and only add the button and the calculator.**

**Push back** if anything here conflicts with how the code works. Before you write code, tell me which files you'll touch, how the POS currently captures barcode scans, and how you'll load the maths library.

## 1. Where the buttons go

| Place | Position |
|---|---|
| POS header, desktop | Icon button at the start of the right-hand actions, left of Parked sales |
| POS header, phone | Icon button beside the scan button |
| Checkout dialog header | Icon button left of the close button. Same on phone |

- 44 × 44 px, calculator icon, `aria-label="Calculator"`, tooltip "Calculator (Alt + C)" on desktop.
- Default: white with a grey border. While the calculator is open: light primary tint, primary icon and border, `aria-pressed="true"`.
- The button toggles the calculator. Alt + C does the same. Check that shortcut is free first; if not, suggest another.
- Don't add it to any other page yet.

## 2. The panel

**Desktop and tablet:** a floating, non-modal panel, 320 px wide.
- On the POS it opens over the product area, right-aligned beside the cart and below the search box. It must never open over the cart, the total or the search box.
- In checkout it opens beside the dialog. If there isn't room, place it where it doesn't cover the amount fields.
- It must work while the checkout dialog is open: check the dialog's focus trap and outside-click handling, so using the calculator doesn't close checkout.
- Drag it by its header, and keep it inside the window. The page behind stays usable.

**Phone:** a bottom sheet with 56 px keys. Tapping the dimmed area or ✕ closes it.

Closing and reopening keeps the current calculation.

**Contents, top to bottom**
1. Header: "Calculator", History (clock icon), Close.
2. Display: the calculation on a small line, the live answer large below it. The answer updates while typing, before `=` is pressed. Long answers shrink to fit and never get cut off.
3. **Cart total ₦…** button and **Copy** button. Copy says "Copied" for about 1.5 s and copies the plain number, without ₦ or commas. If the cart is empty, hide Cart total and let Copy fill the row.
4. Keys:

```
AC  ⌫   %   ÷
7   8   9   ×
4   5   6   −
1   2   3   +
0   00  .   =
```

## 3. History

The clock icon swaps the keypad for the history list, inside the same panel or sheet (see the `history` images).
- Newest first, up to 20. Each row shows the calculation and its answer.
- Tapping a row puts its answer into the current calculation and returns to the keypad.
- Footer: **Clear** and **Back to keypad**. Empty state: "No calculations yet".
- Keep it in memory only. Clear it on sign-out, because devices are shared. Don't sync it.

## 4. Rules that must hold

1. **It never changes the sale.** Cart total is read-only input. The calculator can't write to the cart, prices, discounts, payments or any stored record.
2. **It never catches a barcode scan.** Scanners type like a keyboard and end with Enter.
   - Opening the calculator must not move focus into it.
   - Pressing its keys with mouse or touch must not take focus away from the field that had it (for example, `preventDefault` on `mousedown`).
   - Physical keys go to the calculator only when its display has focus, which shows a primary-colour border.
   - If a scan arrives while the display has focus, it must still go to the POS. Reuse our existing scan detection if we have it.
3. **It works fully offline**, including the first time it's opened. If the library is loaded on demand, precache that chunk.

Keyboard, when the display is focused: digits, `.`, `+ - * / %`, `x` for ×, Enter or `=`, Backspace, Delete or `c` for AC, Esc to close.

## 5. The maths

Use **mathjs** to evaluate; build only the UI. I tested version 15.3.0:

- `7250 - 10%` gives 6525, which is the percent behaviour we want.
- `0.1 + 0.2` gives 0.30000000000000004, so round every answer to 12 significant digits before showing, copying or reusing it.
- `10 / 0` gives `Infinity`, so show "Can't divide by 0" and don't save it to history.
- `9%5` is read as a remainder (4). If a digit is typed straight after `%`, insert `×` first.
- Minified and gzipped with esbuild, `evaluate` from `mathjs` is about 193 KB, and from `mathjs/number` about 111 KB. That's a lot for a calculator, so **load it only when the calculator first opens**, and don't add it to the main POS bundle. If you know a smaller maintained library that passes the tests below, propose it before using it.

Only pass strings built from our own keys to the evaluator. Never evaluate pasted or scanned text.

Input rules: a second operator replaces the first; one decimal point per number; no leading zeros; at most 12 digits per number; a trailing operator is ignored in the live answer. After `=`, a digit starts a new calculation and an operator continues from the answer.

**Tests to write**

| Input | Result |
|---|---|
| `7250 − 10 %` | 6,525 |
| `7250 + 7.5 %` | 7,793.75 |
| `2 + 3 × 4` | 14 |
| `0.1 + 0.2` | 0.3 |
| `50 % × 8` | 4 |
| `9 %` then `5` | 9% × 5 = 0.45 |
| `25`, `00`, `0`, `+ 5` | 25,005 |
| `5 + − 2` | 3 |
| `5 + 1 =` then `+ 4` | 10 |
| `5 + 1 =` then `9` | 9 |
| `10 ÷ 0` | Can't divide by 0 |

## 6. Look

- **Use our theme tokens, not the hex codes in the mockups**, so it follows the user's colour theme and dark mode. The mockups use navy `#0B3B7A` as a stand-in for the primary colour.
- Number keys: light grey. Operators and `%`: light primary tint with primary text. `=`: solid primary. AC: red text on white. ⌫: white.
- Panel radius 18 px, keys 12 px, 8 px gaps. Desktop keys are 50 px high. Inter, with tabular numbers.
- Answers have thousands separators and no ₦ sign, because a result can be a quantity.
- Every key is a real `<button>` with a label. The answer is announced to screen readers (`aria-live="polite"`).

## Done when

- [ ] The button opens and closes the calculator from the POS header and the checkout dialog, on desktop and phone.
- [ ] With the calculator open, scanning a barcode adds the product to the cart and types nothing into the calculator. Test this with the display focused and unfocused.
- [ ] Using every calculator button leaves the cart, totals and payment fields unchanged.
- [ ] It works in airplane mode after a fresh load, without having been opened before.
- [ ] All the tests above pass, and it looks right in light and dark mode.
- [ ] The main POS bundle hasn't grown by the size of the maths library.
