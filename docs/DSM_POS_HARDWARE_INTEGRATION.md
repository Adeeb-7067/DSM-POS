# DSM-POS hardware integration

Status 19 Dec 2026: **no device has been tested on real hardware.** Everything below "Supported today" relies on standard browser behaviour.

## Supported today

| Device | How | Evidence |
|---|---|---|
| USB or Bluetooth barcode/QR scanner in keyboard (HID) mode | Types into the POS scan box, which keeps focus. Enter adds the item. Resolves SKU, `DSM1:` code, hyphen form and lowercase | Browser QA (typed codes). Not tested with a physical scanner |
| A4 invoice printer | Browser print of the A4 sheet. A compact style is available | Code. Not printed on the shop's printer |
| Label printing | Browser print of the QR label sheet (fixed 19 Dec) | Code. Not printed |
| Counter identity | `Register.deviceId` for cashier PIN login | API test |

## Not built

- Device registry with model, connection, counter and last test.
- Scanner test page that does not touch stock (plan Task 14).
- 80 mm thermal receipt layout and ESC/POS direct printing.
- Cash-drawer kick.
- Customer-facing display.
- Card terminal integration.
- Dynamic UPI QR with server-side payment confirmation.
- Camera scanning.
- Scales.
- Attendance devices.

## Constraints to respect

- **Browsers cannot open a cash drawer or print silently.** Both need either a printer that kicks the drawer on print (driver setting) or a small local print bridge (for example QZ Tray or a Node service on the counter PC).
- **WebUSB and WebHID** work only in Chromium over HTTPS with a user gesture. Keyboard-mode scanners need neither, so they stay the default.
- **Payment status must come from the provider** (webhook or status API), never from the customer's screen.

## Blocked until the pilot counter's devices are chosen

The scanner, receipt printer and A4 printer models are still to be chosen: see `tasks/plan.md` → Decisions. Each device moves to "Supported" only after the T01–T06 counter checks pass on it.
