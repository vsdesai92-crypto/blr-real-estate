# blr-real-estate

A market-watch tracker for residential real estate in North Bangalore. It collects RERA project data every week and shows it, together with listing prices, on a web dashboard, so the market can be followed over time.

**Dashboard:** https://vsdesai92-crypto.github.io/blr-real-estate/

## Goal

Watch the market. This is not a buying tool: there is no budget, shortlist or EMI planning, only what is being built and sold, where, and at what price.

## Scope

**Zones and areas.** Projects are grouped into three zones and, within them, areas based on the hobli in the RERA address (with a place-name fallback):

| Zone | Areas |
|---|---|
| North | Yelahanka (incl. Jakkur, Thanisandra, Kogilu), Jala (incl. Bagalur, Aerospace Park), Kasaba (Hebbal, Nagavara, Hennur), Bidarahalli |
| North-West | Yeshwanthpur (incl. Peenya, Jalahalli, Dasarahalli), Dasanapura, Hesaraghatta, Nelamangala, Doddaballapura |
| Devanahalli | Devanahalli Kasaba, Kundana, Vijayapura, Channarayapatna |

The taluks covered are Bengaluru North, Yelahanka, Devanahalli, Nelamangala and Doddaballapura. The mapping lives in [config/areas.json](config/areas.json) and can be edited.

**Property types:** apartments, villas and independent houses (RERA "Residential/Group Housing"), and plots (RERA "Plotted Development"). Mixed and commercial projects are available in the dashboard's type filter. Rentals are out of scope.

## What the dashboard shows

- **Summary tiles:** projects with their split by zone (or by stage within one zone), new RERA registrations in the last 12 months with a quarterly sparkline, homes launched, projects past their proposed completion date, and the latest median asking price.
- **New RERA projects per quarter**, by zone.
- **Busiest areas:** projects per area; tap a bar to filter to that area.
- **Asking price:** median ₹ per sq ft per month, by zone.
- **Projects:** builder, village and area, type and stage, completion date, units or plots, project cost, land and complaints, with a link to each project's full RERA details.
- **Listings.**

Every view follows the zone chips and the area, type and search filters. Each chart has a table view.

### On a phone

The dashboard is built for phones first: charts resize to the screen, tables become cards, and controls are thumb-sized. It has light and dark modes (the moon/sun button; it follows the phone's setting until you choose).

To add it to the home screen, open the dashboard link, then:
- **iPhone (Safari):** Share → Add to Home Screen.
- **Android (Chrome):** menu → Add to Home screen (or Install app).

It then opens full-screen with its own icon, and shows the last loaded data when offline.

## Data

| Source | How | Status |
|---|---|---|
| Karnataka RERA | [karnataka-rera-projects](https://github.com/Vonter/karnataka-rera-projects) by Vonter, which republishes the [Karnataka RERA portal](https://rera.karnataka.gov.in/) | Collected weekly |
| Listings, by hand | Rows in [data/listings/manual.csv](data/listings/manual.csv) | Ready to use |
| Listings, from property sites | One collector per site, writing its own CSV to `data/listings/` | Not built yet: each site's terms must be checked first |

RERA has no sale prices, so the price chart depends on listings.

### Adding a listing by hand

Add a row to `data/listings/manual.csv` and push. Columns:

| Column | Example | Notes |
|---|---|---|
| `date_seen` | `2026-12-18` | Required, YYYY-MM-DD |
| `zone` | `North` | North, North-West or Devanahalli; filled from RERA if `rera_reg` is given |
| `area` | `Yelahanka` | As in the dashboard's area list |
| `locality` | `Thanisandra` | Free text |
| `type` | `Apartment` | Apartment, Plot, Villa or House |
| `title` | `3BHK, 1,650 sq ft, Tower B` | |
| `builder` | | |
| `price_inr` | `14500000` | Asking price in rupees |
| `size_sqft` | `1650` | Super built-up for flats, plot area for plots |
| `rera_reg` | `PRM/KA/RERA/...` | Optional; links the listing to its RERA project |
| `source` | `manual` | |
| `url` | | |
| `notes` | | |

## How it runs

- **Every Monday at 09:00 IST**, and on every push to `main`, the [workflow](.github/workflows/update.yml) collects RERA data, commits any changes to `data/`, builds the dashboard data and publishes `site/` to GitHub Pages. It can also be run by hand from the Actions tab.
- Everything is plain Python 3 with no extra packages, and a static HTML/JS page.

### Running it locally

```bash
python3 scripts/collect_rera.py
python3 scripts/build_site.py
python3 -m http.server 8765 --directory site
```

Then open http://localhost:8765.

## Files

```
config/areas.json          taluks, hoblis, zones and place-name fallbacks
scripts/collect_rera.py    downloads and filters RERA projects -> data/rera_projects.json
scripts/build_site.py      merges RERA and listings -> site/data.json
scripts/make_icons.py      draws the app icons in site/icons/
data/rera_projects.json    the filtered RERA projects (updated weekly)
data/listings/*.csv        listings (manual.csv, plus one file per future collector)
site/                      the dashboard
```

## Notes and limitations

- About 1 in 8 projects cannot be placed in an area from its address and shows as "Other (taluk)".
- "Past proposed completion" means RERA's latest completion date has passed and the project is not marked Completed. Many of these are finished but not updated on RERA.
- Unit counts are missing for many RERA projects, so "homes launched" undercounts.

## License

RERA data comes from [karnataka-rera-projects](https://github.com/Vonter/karnataka-rera-projects) under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/); some contents are copyright Karnataka RERA. The derived data in `data/` and on the dashboard is offered under the ODbL as well.
