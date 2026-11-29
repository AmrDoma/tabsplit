# TabSplit

Cross-platform React Native and Expo bill-splitting app built for Egyptian group dining. Scan thermal receipts with local Tesseract OCR, tap diners to split shared platters, allocate **12% service charge + 14% Egypt VAT** down to the exact piastre without rounding drift, simplify multi-bill group IOUs, and publish web-viewable InstaPay settlement links.

## Preview

![TabSplit Mobile Preview](docs/preview.gif)

## Capabilities

Restaurant bills in Cairo routinely combine shared appetizers, promo discounts, a 12% service charge, and 14% VAT on top of `(subtotal + service)`. TabSplit models currency as integer piastres (`1 EGP = 100 piastres`) and distributes every line item, discount, and tax component with `BigInt` Hamilton Largest-Remainder math so individual shares always sum to the exact receipt total.

- Runs local `tesseract.js` WASM OCR on receipt photos and parses quantities, item labels, and prices without losing leftover piastres on multi-quantity lines.
- Includes four one-tap Cairo presets (*Zooba Zamalek*, *Espresso Lab Maadi*, *What The Crust*, *Sobhy Kaber*) for quick testing.
- Collapses multi-bill group IOUs into at most `N - 1` direct InstaPay transfers via a greedy min-cash-flow solver.
- Publishes `/s/:slug` web cards to a FastAPI + SQLite backend where recipients check their itemized share, copy the payer's `@instapay` handle, and mark transfers paid.

## Stack

- `mobile/`: React Native (`react-native-web` + Expo Router layout), TypeScript 5.7 (`strict: true`, zero `any`), `tesseract.js`, and Vitest specs.
- `backend/`: FastAPI, atomic SQLite persistence, and `pytest` API specs.

## Running Locally

```bash
# 1. Start the Share Link API (:8089)
cd backend
uv venv .venv && uv pip install --python .venv/bin/python -e ".[dev]"
.venv/bin/pytest
.venv/bin/uvicorn app.main:app --port 8089

# 2. Start the Interactive Mobile Studio (:3039) or Expo CLI
cd ../mobile
npm install
npm run test
npm run dev
```
