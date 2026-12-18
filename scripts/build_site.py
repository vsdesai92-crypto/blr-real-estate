#!/usr/bin/env python3
"""Combine RERA projects and listings into site/data.json for the dashboard.

Listings come from every CSV in data/listings/ (manual.csv plus any file a
collector writes), all with the columns of data/listings/manual.csv.
Uses only the Python standard library.
"""
from __future__ import annotations

import csv
import json
import statistics
import sys
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RERA = ROOT / "data" / "rera_projects.json"
LISTINGS_DIR = ROOT / "data" / "listings"
LOCALITY_PRICES = ROOT / "data" / "locality_prices.csv"
OUT = ROOT / "site" / "data.json"

TYPES = {"apartment": "Apartment", "flat": "Apartment", "plot": "Plot", "site": "Plot",
         "villa": "Villa / house", "house": "Villa / house", "independent house": "Villa / house",
         "row house": "Villa / house"}


def quarter(d: str | None) -> str | None:
    if not d or len(d) < 7:
        return None
    y, m = int(d[:4]), int(d[5:7])
    return f"{y}-Q{(m - 1) // 3 + 1}"


def to_float(v: str | None) -> float | None:
    try:
        return float(str(v).replace(",", "").strip())
    except (TypeError, ValueError):
        return None


def load_listings(rera_by_reg: dict) -> tuple[list[dict], list[str]]:
    listings, problems = [], []
    for path in sorted(LISTINGS_DIR.glob("*.csv")):
        with path.open(newline="", encoding="utf-8") as f:
            for n, row in enumerate(csv.DictReader(f), start=2):
                if not any((v or "").strip() for v in row.values()):
                    continue
                price, size = to_float(row.get("price_inr")), to_float(row.get("size_sqft"))
                seen = (row.get("date_seen") or "").strip()
                try:
                    date.fromisoformat(seen)
                except ValueError:
                    problems.append(f"{path.name}:{n}: date_seen must be YYYY-MM-DD, got {seen!r}")
                    continue
                kind = TYPES.get((row.get("type") or "").strip().lower(), (row.get("type") or "").strip() or None)
                reg = (row.get("rera_reg") or "").strip() or None
                project = rera_by_reg.get(reg) if reg else None
                listings.append({
                    "date_seen": seen,
                    "month": seen[:7],
                    "zone": (row.get("zone") or "").strip() or (project or {}).get("zone"),
                    "area": (row.get("area") or "").strip() or (project or {}).get("area"),
                    "locality": (row.get("locality") or "").strip() or (project or {}).get("village"),
                    "type": kind,
                    "title": (row.get("title") or "").strip() or None,
                    "builder": (row.get("builder") or "").strip() or (project or {}).get("promoter"),
                    "price_inr": price,
                    "size_sqft": size,
                    "price_per_sqft": round(price / size) if price and size else None,
                    "rera_reg": reg,
                    "rera_id": (project or {}).get("id"),
                    "source": (row.get("source") or path.stem).strip(),
                    "url": (row.get("url") or "").strip() or None,
                    "notes": (row.get("notes") or "").strip() or None,
                })
    return listings, problems


def rera_trends(projects: list[dict]) -> list[dict]:
    """New RERA registrations per quarter, by zone and type."""
    agg = defaultdict(lambda: {"projects": 0, "units": 0, "plots": 0})
    for p in projects:
        q = quarter(p.get("registered"))
        if not q or p.get("status") != "Approved":
            continue
        a = agg[(q, p["zone"], p.get("type") or "Unknown")]
        a["projects"] += 1
        a["units"] += p.get("units") or 0
        a["plots"] += p.get("plots") or 0
    return [{"quarter": q, "zone": z, "type": t, **v} for (q, z, t), v in sorted(agg.items())]


def price_trends(listings: list[dict]) -> list[dict]:
    """Median price per sq ft per month, by area and property type."""
    groups = defaultdict(list)
    for l in listings:
        if l["price_per_sqft"] and l["area"]:
            groups[(l["month"], l["zone"], l["area"], l["type"])].append(l["price_per_sqft"])
    return [{"month": m, "zone": z, "area": a, "type": t,
             "median_per_sqft": round(statistics.median(v)), "listings": len(v)}
            for (m, z, a, t), v in sorted(groups.items(), key=lambda kv: tuple(str(x) for x in kv[0]))]


def load_locality_prices() -> list[dict]:
    if not LOCALITY_PRICES.exists():
        return []
    out = []
    with LOCALITY_PRICES.open(newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            avg = to_float(r.get("avg_per_sqft"))
            if not avg:
                continue
            out.append({"q": r["quarter"], "loc": r["locality"], "zone": r["zone"], "area": r["area"], "type": r["type"],
                        "avg": round(avg), "low": round(to_float(r["low_per_sqft"]) or 0) or None,
                        "high": round(to_float(r["high_per_sqft"]) or 0) or None})
    return out


def main() -> int:
    rera = json.loads(RERA.read_text())
    projects = rera["projects"]
    today = date.today().isoformat()
    for p in projects:
        p["past_due"] = bool(p.get("completion") and p["completion"] < today
                             and p.get("stage") != "Completed" and p.get("status") == "Approved")
    listings, problems = load_listings({p["reg_number"]: p for p in projects if p.get("reg_number")})
    for msg in problems:
        print("skipped listing:", msg, file=sys.stderr)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "built_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "rera_collected_at": rera["collected_at"],
        "rera_source": rera["source"],
        "rera_source_url": rera["source_url"],
        "projects": projects,
        "listings": listings,
        "rera_trends": rera_trends(projects),
        "price_trends": price_trends(listings),
        "locality_prices": load_locality_prices(),
    }, separators=(",", ":"), ensure_ascii=False))
    print(f"site/data.json: {len(projects)} projects, {len(listings)} listings, {len(problems)} skipped, "
          f"{len(load_locality_prices())} locality price points")
    return 0


if __name__ == "__main__":
    sys.exit(main())
