# POS scan mode redesign

## Context

The POS barcode scanner is currently a modal: it opens, reads one barcode, closes, and the cashier has to look at the cart to see whether the item went in. We're replacing it with a **scan mode** that stays open. Each scan adds the product, gives instant feedback (beep, flash, toast), and keeps the live cart visible under the camera, so a cashier can scan a whole basket without leaving the screen.

Design references are in `refs/UI-UX-focused-redesigns/pos-scan-mode/` (unzipped from `dumosrx-pos-scan-mode.zip`):
- `mobile/01-scan-mode@2x.png`: camera on top, cart below, total and Checkout fixed at the bottom
- `mobile/02-unknown-barcode-toast@2x.png`: the toast and red frame when a scanned code isn't found
- `mobile/03-unknown-barcode-sheet@2x.png`: the panel for linking an unknown barcode to a product
- `desktop/01-scan-mode@2x.png`: camera, barcode input and scan log on the left; cart on the right
- `mobile/html/` and `desktop/html/`: the same screens as HTML. Read these for exact spacing, sizes and colours. `mobile/html/scan-mode.html` is clickable: tap the camera to simulate scans, including the beep and the undo.

Treat the designs as the target for layout and behaviour, but use our existing components, tokens and icons, not new one-off styles. Prices and product names in the designs are placeholders.

**Before writing code:** read the current scanner component, the barcode library it uses, how products are looked up offline, and how the POS cart state works. Then give me a short plan (files to touch, anything you'd do differently). If you disagree with something below, say so and explain why. Don't just follow it.

## Hard rules

- **Offline first.** Barcode lookup must run against the local database only, never a network call. Scanning has to work with no internet.
- **One cart.** Scan mode uses the existing POS cart store. No second copy of the cart. Leaving scan mode keeps the cart as it is.
- Don't change checkout, and don't break the current search-and-add flow.
- Avoid new heavy dependencies. Generate sounds in code; no audio files.
- Keep business logic out of components: put the scan pipeline, dedupe and HID buffer in hooks or modules that can be tested without the UI.

## 1. One pipeline for every input

Create a single `handleScannedCode(code, source)`, where `source` is `'camera' | 'hid' | 'manual'`. Camera, USB/Bluetooth scanner and the typed barcode box all go through it.

1. Trim the code (don't strip letters; Code128 can contain them).
2. Look up the product by barcode in the local DB.
3. Resolve to one of these outcomes, each with its own feedback (see 3):
   - **added**: increment the cart line if it exists, otherwise add it with qty 1
   - **unknown**: no product has this barcode
   - **out_of_stock / insufficient_stock**: follow the stock rules the POS already uses. Don't add the item; show "Only N left" or "Out of stock".
   - **multiple_matches**: more than one product shares the barcode. Show a quick picker.
4. If the product tracks batches or expiry *and the POS already supports batches*, pick the earliest-expiring batch that has stock (FEFO) automatically. If batches aren't supported yet, skip this and tell me.

## 2. Duplicate-read protection (camera only)

The camera decodes the same barcode many times a second, so one hold must not add 5 units.

- A code read from the camera is accepted again only after it has **not been decoded for at least 1000 ms**. While the barcode stays in the frame, the timer keeps resetting, so holding it there adds exactly one.
- HID and manual input are **not** deduped: two scans on a USB scanner mean two units.
- Make the window a constant that's easy to change, and unit test it.

## 3. Feedback

| Outcome | Sound | Frame | Toast |
|---|---|---|---|
| added | one short high beep (~1800 Hz, square, ~90 ms) | flashes green ~700 ms | ✓ "Added {name}" · "{unit price} · now {qty} in cart" · **Undo** |
| unknown | two low tones (~420 Hz then ~300 Hz) | flashes red | see section 5 |
| stock problem | the same two low tones | flashes red | ! "Only {n} left" / "Out of stock" |

- Use the Web Audio API with one shared `AudioContext`. Create or resume it inside the tap that opens scan mode, or browsers will block it.
- Call `navigator.vibrate(40)` on success and `[60, 60, 60]` on error, but only if `navigator.vibrate` exists (iOS doesn't have it).
- Add a **sound toggle** in the scan header. Save it per device in the existing settings/preferences store (or localStorage if that's what we use for device prefs).
- The toast is one element, replaced by each new scan (not stacked). It auto-hides after about 3.5 s, uses `role="status"` / `aria-live="polite"`, and its Undo removes exactly what that scan added.
- The cart row that just changed gets a brief highlight (light blue background that fades).
- The animated scan line stops when `prefers-reduced-motion: reduce` is set.

## 4. Layout

**Phone and small tablet (portrait)**, full screen rather than a sheet:
- Dark header: close (back to POS), title "Scan items" with the store name, sound toggle, and a torch button (only shown if supported).
- Camera area about 300 px tall, with a **wide, short** scan frame (about 290×120) suited to 1D barcodes, and the hint "Hold steady over the barcode".
- The toast sits on the boundary between the camera and the cart.
- Cart panel: header with item count and the customer chip (reuse the existing customer picker), scrolling list where each row has name, unit price, − qty + stepper and line total, then a fixed footer with Total and **Checkout**.
- The + button is disabled when the line reaches the available stock.

**Desktop and landscape tablet** (use our existing breakpoint, around ≥ 900 px):
- Scan mode stays inside the POS page, not in a modal. The header shows a "Scan mode" chip and an **Exit scan mode** button.
- Left column: camera card (switch camera, pause camera, toast in the bottom-left), then a **Barcode** input, then a **Scan log** of the last ~10 scans with time, product and result. Unknown codes in the log get a **Link** action.
- Right column: cart, same rows as on phone, with subtotal, discount, total and Checkout.
- On desktop the USB scanner is the main input and the camera is a fallback (laptop webcams have fixed focus and struggle with barcodes). Make sure the layout still works if the camera is paused or no camera exists.

## 5. Unknown barcode

- Pause **decoding**, not the camera stream, so it doesn't fire again. Red frame, error tone.
- **Phone:** a bottom sheet with "Barcode not in your products", the code in monospace, and these buttons:
  - **Link to existing product** (primary): open product search. When a product is picked, save the barcode to it, add it to the cart and resume scanning. The barcode save must go through the normal offline sync/outbox path like any other product edit.
  - **Search**: the normal product search.
  - **New product**: only for users with inventory permission. Prefill the barcode.
  - **Skip and keep scanning**
- **Desktop:** don't block the screen. Show it in the toast and scan log with a Link action, and keep scanning.

## 6. USB / Bluetooth (HID) scanners

These behave like keyboards: they type the code very fast and press Enter.

- While scan mode is open (and also on the normal POS screen, so cashiers don't have to open scan mode first), listen for fast keystrokes. Buffer the characters when the gap between keys is under ~35 ms, finish on Enter (or Tab), and need a minimum length of 6. Then send the code through `handleScannedCode(code, 'hid')`.
- Ignore it when focus is in a normal text input other than the barcode box, so a cashier typing a customer name isn't hijacked. Prevent the Enter from submitting anything else.
- We can't detect the hardware in advance, so show the "USB scanner ready" chip after the **first** HID scan of the session.
- Unit test the buffer: fast input becomes a code, slow human typing is ignored, and Enter ends a scan.

## 7. Camera

- Use `facingMode: 'environment'` on phones. Remember the chosen camera (`deviceId`) per device.
- Show the torch toggle only when `track.getCapabilities().torch` is supported.
- Only look for **EAN-13, EAN-8, UPC-A, UPC-E and Code128**.
- Use the native `BarcodeDetector` where it exists, and fall back to the library we already use. Decode only the scan-frame region if the library allows it.
- Stop all tracks on exit, on unmount and when the page is hidden (`visibilitychange`). Restart when the page is visible again.
- Tauri: check that camera permission works in the desktop build (macOS needs `NSCameraUsageDescription`). If it doesn't, the barcode input and HID scanning must still work.

## Phases

Build and show me each phase before moving to the next.

1. Scan pipeline, dedupe, stay-open scan mode, feedback (beep, vibrate, flash, toast, Undo, row highlight) and the phone layout.
2. Unknown barcode flow, stock warnings and the multiple-matches picker.
3. HID scanner support, the desktop layout and the scan log.

After each phase, tell me what changed (files), what you tested, and anything you pushed back on or left out. Add unit tests for the dedupe window and the HID buffer. Also give me a short manual test checklist (phone camera, laptop webcam, USB scanner, offline, unknown code, low stock).
