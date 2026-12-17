# Dental Treatment Quote — Nodens Care, Istanbul

A quote builder for dental treatment. Pick treatments for a patient (implants, bone graft,
sinus lift, zirconium crowns, veneers, All-on-4…) on a tooth chart. It totals the price for
1 visit or 2 visits and gives you a branded **PDF with a 3D picture of the planned treatment**.

Plain HTML/CSS/JS, no build step. Runs free on GitHub Pages.

## Features

- **Type the treatment in one sentence** (English, French or Arabic), e.g.
  *"All-on-6 both jaws Straumann, 2 extractions on 36 and 46, open sinus lift left, in Arabic, patient John Smith"*.
  The app shows what it understood (lines per visit, stay, total, questions) and changes nothing until you press
  *Apply*. Templates (All-on-6, All-on-4, full zirconium, implants + zirconium, healed implants), the All-on buttons
  and the request box all use the same plan builder (`js/plan.js`).
- **Clinic rules built in**: All-on-6 = 6 implants per jaw at visit 1, then a 14-unit zirconia bridge per jaw at
  visit 2 (no jaw named means both; temporary teeth only if asked). Full zirconium alone = 14 + 14 in one visit.
  Implants + zirconium = implants (and extractions etc.) first, zirconium second. Healed implants = one visit, no
  implant charge. All-on-4 keeps 12 units per jaw. Counts that disagree ("28 total, 8 upper + 6 lower") are stopped
  with a question; a known count without teeth is kept as "positions to confirm", never invented.
- **Visits and stay**: two visits default to 4 days / 3 nights, 3–6 months healing, then 7 days / 6 nights; full
  zirconium alone to 7 / 6. For each trip: hotel, airport transfer, breakfast, clinic transfers and translator,
  each *billed*, *included*, *extra* or *not included*. All editable.
- **Prices**: itemized, fixed per visit, or fixed total (the payment split stays "to confirm" until you set it).
  Missing prices are flagged, never charged as 0. Totals are counted in cents so visits always add up.
- **Lines** keep their source (template, request, chart, old quote), stage, jaw, teeth, units, brand, a price
  snapshot and a billing status. Re-applying a template updates its own lines instead of adding them twice.
  Undo is one button away.
- **Patient proposal**: preview it before sending. Summary, timeline, surgery and final result in 3D, prices per
  visit with stay and inclusions, what is not included, explanations, next steps, the dentist's confirmation notice,
  cash / no pre-payment, and always last: *This price is valid for 2 months only.* Internal notes never appear on it.
- **Options**: *Save & make option* keeps this quote and opens a copy (option B…); compare saved options side by side
  in *Saved quotes* (each with its own total, never added together).

- **English, French, Arabic**: switch the app language at the top; pick the PDF language next to *Download PDF*.
  Arabic is right-to-left in both the app and the PDF.
- **Patient**: name and expected date only
- **Tooth chart (FDI numbers)**: select teeth, then tap a treatment. With no tooth selected, the app asks where:
  tap the teeth (implants, crowns, graft…), choose the jaw (temporary teeth, night guard) or the sinus side (sinus lift).
  *Change teeth* on any line moves it later.
- **All-on-4 / All-on-6** buttons: choose the jaw (both by default), the implant brand, temporary teeth (off by
  default) and "surgery only". Only the chosen jaw changes in 3D.
- **3D treatment view**: with 2 visits, switch between *After visit 1* (implants healing, no teeth yet) and
  *Final result* (temporary and final teeth are never shown together). Everything added shows straight away. Implants are shown where they are placed, crowns,
  temporary teeth, bone graft, sinus lift (dome, with the side window for open), night guard, extraction, root canal and All-on.
  Each treatment has its own colour on the chart, in the 3D view and in the legend.
- **What will be done**: a written explanation of every treatment, in the chosen language (in the app and the PDF)
- **Payment**: always cash, no pre-payment. 1 visit = paid at the clinic; 2 visits = each visit paid at that visit.
- **PDF**: logo, patient, 3D views, explanations, prices by visit, the cash/no-pre-payment line, and always at the
  end: *This price is valid for 2 months only.*
- **Price list**: names in 3 languages, price, charged per (tooth / cc / jaw / sinus side / night / trip / once; leave the price empty if not set yet), visit,
  3D type, and the explanation text (*Text* button)
- **Saved quotes**: save, reopen and duplicate quotes, and export/import them as JSON for backup
- Everything stays in the browser (`localStorage`). Patient data is never sent anywhere or published:
  share a PDF yourself. Older saved quotes open unchanged (never repriced).

## Running it

The 3D view and the PDF need the page to be served over http. They don't work if you
double-click `index.html`. You have two options:

- **Online (recommended)**: GitHub Pages, see below.
- **On this computer**: double-click `start.bat`. It needs Node.js, and opens http://127.0.0.1:5174.

## Put it online with GitHub Pages

1. Create an empty repository on GitHub (e.g. `dental-quote`), then from this folder:
   ```
   git commit -m "Dental quote calculator"
   git remote add origin https://github.com/<your-user>/dental-quote.git
   git push -u origin main
   ```
2. On GitHub: **Settings → Pages → Deploy from a branch → `main` / root → Save**.
3. A minute later it's live at `https://<your-user>.github.io/dental-quote/`.

## Files

```
index.html        page layout
css/style.css     styles (app + PDF document)
js/i18n.js        all text in English, French and Arabic (+ treatment explanations)
js/defaults.js    default clinic settings, price list, 3D colours
js/plan.js        plan engine: sentence reader, templates, visits, stay, totals (no screen code)
js/app.js         screens, saved quotes, PDF
js/viz3d.js       3D teeth (three.js)
img/              logo
start.bat         run locally
```

The 3D images are illustrations of the plan, not scans of the patient. The PDF says so.
