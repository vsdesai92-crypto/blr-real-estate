#!/usr/bin/env python3
"""Collect average asking price per sq ft by locality from Magicbricks'
public "Property Rates & Price Trends" pages.

Note: Magicbricks' Terms of Use prohibit automated extraction without
written consent. The owner of this repository chose to collect anyway; the
collector keeps the load minimal (one pass a week, a few seconds between
requests, only the rates pages its robots.txt allows) and keeps locality
averages only, never individual listings.

Each page carries the last five quarters; quarters accumulate in
data/locality_prices.csv, so history grows beyond five over time.
Uses only the Python standard library.
"""
from __future__ import annotations

import csv
import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config" / "price_localities.json"
OUT = ROOT / "data" / "locality_prices.csv"
BASE = "https://www.magicbricks.com/Property-Rates-Trends"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
DELAY_S = 3
TYPES = {"10002": ("Apartment", "Multistorey-Apartment"), "10000": ("Plot", "Residential-Plot"), "10001": ("House", "Residential-House")}
FIELDS = ["quarter", "locality", "zone", "area", "type", "avg_per_sqft", "low_per_sqft", "high_per_sqft", "fetched_on", "source"]
MONTHS = {"Jan": 1, "Apr": 2, "Jul": 3, "Oct": 4}


def slug(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", name).strip("-")


def fetch_state(url: str) -> dict | None:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en-IN,en;q=0.9"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read().decode("utf-8", "ignore")
    i = raw.find("window.SERVER_PRELOADED_STATE_")
    if i < 0:
        return None
    state, _ = json.JSONDecoder().raw_decode(raw[raw.find("{", i):])
    return state.get("ratesAndTrendsLocReducer")


def quarter_key(label: str) -> str | None:
    """"Jul-Sep'25" -> "2025-Q3"."""
    m = re.match(r"([A-Z][a-z]{2})-[A-Z][a-z]{2}'(\d{2})", label or "")
    if not m or m.group(1) not in MONTHS:
        return None
    return f"20{m.group(2)}-Q{MONTHS[m.group(1)]}"


def rows_from(state: dict, locality: str, meta: dict, kind: str, today: str) -> list[dict]:
    g = state.get("graphData") or {}
    per = 9.0 if (g.get("pu") or "").lower().startswith("/sq-yrd") else 1.0   # plots are quoted per sq yard
    out = []
    qs, avg = g.get("quarterValues") or [], g.get("averageRangeValues") or []
    low, high = g.get("lowerRangeValues") or [], g.get("upperRangeValues") or []
    for i, label in enumerate(qs):
        q = quarter_key(label)
        if not q or i >= len(avg) or not avg[i]:
            continue
        out.append({
            "quarter": q, "locality": locality, "zone": meta["zone"], "area": meta["area"], "type": kind,
            "avg_per_sqft": round(avg[i] / per),
            "low_per_sqft": round(low[i] / per) if i < len(low) and low[i] else "",
            "high_per_sqft": round(high[i] / per) if i < len(high) and high[i] else "",
            "fetched_on": today, "source": "Magicbricks",
        })
    return out


def load_existing() -> dict:
    if not OUT.exists():
        return {}
    with OUT.open(newline="", encoding="utf-8") as f:
        return {(r["quarter"], r["locality"], r["type"]): r for r in csv.DictReader(f)}


def main() -> int:
    cfg = json.loads(CONFIG.read_text())["localities"]
    only = set(sys.argv[1:])
    today = date.today().isoformat()
    rows = load_existing()
    fetched = failed = 0
    for locality, meta in cfg.items():
        if only and locality not in only:
            continue
        first_url = f"{BASE}/{TYPES['10002'][1]}-rates-{slug(locality)}-in-Bangalore"
        try:
            state = fetch_state(first_url)
            fetched += 1
        except (urllib.error.URLError, TimeoutError, ValueError) as e:
            print(f"  ! {locality}: {e}", file=sys.stderr)
            failed += 1
            time.sleep(DELAY_S)
            continue
        if not state:
            print(f"  ! {locality}: no data on page", file=sys.stderr)
            time.sleep(DELAY_S)
            continue
        tabs = state.get("tabsData") or {}
        for type_id, (kind, _) in TYPES.items():
            tab = (tabs.get(type_id) or [{}])[0]
            if not tab.get("present") or not tab.get("salePresent"):
                continue
            page = state
            if type_id != "10002":
                time.sleep(DELAY_S)
                try:
                    page = fetch_state(tab.get("url") or f"{BASE}/{TYPES[type_id][1]}-rates-{slug(locality)}-in-Bangalore")
                    fetched += 1
                except (urllib.error.URLError, TimeoutError, ValueError) as e:
                    print(f"  ! {locality} {kind}: {e}", file=sys.stderr)
                    failed += 1
                    continue
                if not page:
                    continue
            new = rows_from(page, locality, meta, kind, today)
            for r in new:
                rows[(r["quarter"], r["locality"], r["type"])] = r
            print(f"  {locality:24} {kind:9} {len(new)} quarters")
        time.sleep(DELAY_S)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        for key in sorted(rows):
            w.writerow({k: rows[key].get(k, "") for k in FIELDS})
    print(f"Locality prices: {fetched} pages fetched, {failed} failed, {len(rows)} rows in {OUT.name}")
    # Never fail the weekly run just because a site was unreachable; the old data stays.
    return 0


if __name__ == "__main__":
    sys.exit(main())
