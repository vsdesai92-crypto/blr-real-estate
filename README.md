# blr-real-estate

A market-watch tracker for residential real estate in North Bangalore. It collects listings and project data every week and shows them on a web dashboard, so price trends can be followed over time.

## Goal

Watch the market. This is not a buying tool: there is no budget, shortlist or EMI planning, only what is being sold, where, and at what price.

## Scope

**Areas**
- North Bangalore (e.g. Hebbal, Yelahanka, Thanisandra, Jakkur)
- North-West Bangalore (e.g. Yeshwanthpur, Peenya, Jalahalli, Hesaraghatta Road)
- Devanahalli and the airport corridor

**Property types**
- Apartments (resale and under construction)
- Plots
- Villas and independent houses

Rentals are out of scope.

## What it tracks

1. **Listings**: individual properties with price, size, price per sq ft, locality, builder, property type and the date first and last seen.
2. **Locality price trends**: median price per sq ft by locality and property type, week by week.
3. **Builder projects and RERA**: projects in the area with their Karnataka RERA registration, promoter, possession date and status.

## Data

- About 95% is collected automatically, 5% added by hand (for listings or details the collectors miss).
- **Karnataka RERA** (public government data) is the first source.
- **Property listing sites** are added one at a time, only after checking that each site's terms allow automated collection and that it can be reached from GitHub's servers.
- Collection runs **weekly**.

Because this repository is public, all collected data and the dashboard are public too.

## How it runs

- **Collection**: a scheduled GitHub Actions workflow runs the collectors once a week and commits the new data to the repo.
- **Dashboard**: a static web page on GitHub Pages with tables, filters and charts for listings, locality trends and RERA projects.
- **Manual entries**: a data file in the repo that is merged with the collected data.

## Status

Planning. Nothing is built yet.
