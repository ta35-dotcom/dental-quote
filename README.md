# Dental Treatment Quote — Nodens Care, Istanbul

A quote builder for dental treatment. Pick treatments for a patient (implants, bone graft,
sinus lift, zirconium crowns, veneers, All-on-4…) on a tooth chart. It totals the price for
1 visit or 2 visits and gives you a branded **PDF with a 3D picture of the planned treatment**.

Plain HTML/CSS/JS, no build step. Runs free on GitHub Pages.

## Features

- **English, French, Arabic**: switch the app language at the top; pick the PDF language next to *Download PDF*.
  Arabic is right-to-left in both the app and the PDF.
- **Patient**: name and expected date only
- **Tooth chart (FDI numbers)**: select teeth, then tap a treatment. With no tooth selected, the app asks where:
  tap the teeth (implants, crowns, graft…), choose the jaw (temporary teeth, night guard) or the sinus side (sinus lift).
  *Change teeth* on any line moves it later.
- **All-on-4 / All-on-6**: choose the jaw (upper, lower or both) and the implant brand, and optionally add temporary
  teeth and zirconium teeth. Only the chosen jaw changes in 3D.
- **3D treatment view**: everything added shows straight away. Implants are shown where they are placed, crowns,
  temporary teeth, bone graft, sinus lift (dome, with the side window for open), night guard, extraction, root canal and All-on.
  Each treatment has its own colour on the chart, in the 3D view and in the legend.
- **What will be done**: a written explanation of every treatment, in the chosen language (in the app and the PDF)
- **Payment**: always cash, no pre-payment. 1 visit = paid at the clinic; 2 visits = each visit paid at that visit.
- **PDF**: logo, patient, 3D views, explanations, prices by visit, the cash/no-pre-payment line, and always at the
  end: *This price is valid for 2 months only.*
- **Price list**: names in 3 languages, price, charged per (tooth / cc / jaw / sinus side / night / once), visit,
  3D type, and the explanation text (*Text* button)
- **Saved quotes**: save, reopen and duplicate quotes, and export/import them as JSON for backup
- Everything stays in the browser (`localStorage`). Patient data is never sent anywhere.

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
js/app.js         quote logic, saved quotes, PDF
js/viz3d.js       3D teeth (three.js)
img/              logo
start.bat         run locally
```

The 3D images are illustrations of the plan, not scans of the patient. The PDF says so.
