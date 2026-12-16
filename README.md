# Dental Treatment Quote — Nodens Care, Istanbul

A quote builder for dental treatment. Pick treatments for a patient (implants, bone graft,
sinus lift, zirconium crowns, veneers, All-on-4…) on a tooth chart. It totals the price for
1 visit or 2 visits and gives you a branded **PDF with a 3D picture of the planned treatment**.

Plain HTML/CSS/JS, no build step. Runs free on GitHub Pages.

## Features

- **Tooth chart (FDI numbers)**: select teeth, click a treatment, and it's added for those teeth
- **3D treatment view**: upper and lower arches showing implants, zirconium crowns, veneers, bone graft,
  sinus lift, extractions, root canals and All-on-4/6, with tooth-number tags. You can rotate it with the mouse.
- **Payment**
  - **1 visit**: everything paid at the clinic
  - **2 visits**: each treatment is in visit 1 or visit 2 (switch with V1/V2), and each visit is paid on its own
- **Download PDF**: A4, Nodens Care logo
  - Page 1: patient, total and the 3D views (front, right, left) with a legend
  - Page 2: treatments grouped by visit, the amount paid at each visit, notes and terms
- **Your own price list**: edit prices, add or remove treatments, and set for each one: per tooth or flat,
  which visit it normally belongs to, and what the 3D view draws for it
- **Saved quotes**: save, reopen and duplicate quotes, and export/import them as JSON for backup
- Everything stays in the browser (`localStorage`). Patient data is never sent anywhere.

> The default prices in `js/defaults.js` are **samples**. Put your real prices in the *Price list & settings* tab.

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
js/defaults.js    default clinic settings, price list, 3D types
js/app.js         quote logic, saved quotes, PDF
js/viz3d.js       3D teeth (three.js)
img/              logo
start.bat         run locally
```

The 3D images are illustrations of the plan, not scans of the patient. The PDF says so.
