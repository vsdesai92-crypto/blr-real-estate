#!/usr/bin/env python3
"""Collect Karnataka RERA projects for North / North-West Bangalore and Devanahalli.

Source: the karnataka-rera-projects dataset by Vonter
(https://github.com/Vonter/karnataka-rera-projects), ODbL 1.0, itself sourced
from the Karnataka RERA portal. Uses only the Python standard library.

Writes data/rera_projects.json.
"""
from __future__ import annotations

import csv
import io
import json
import re
import sys
import urllib.request
import zipfile
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE_URL = "https://raw.githubusercontent.com/Vonter/karnataka-rera-projects/main/data/rera-projects.csv.zip"
OUT = ROOT / "data" / "rera_projects.json"

HOBLI_RE = re.compile(r"([A-Za-z][A-Za-z.\-]*(?:[\s\-][0-9])?)\s*,?\s*(?:Hob(?:li|ali)\b|\(H\))", re.I)
VILLAGE_RE = re.compile(r"(?:of\s+)?([A-Za-z][A-Za-z.]*(?:\s[A-Za-z][A-Za-z.]*){0,2})\s*(?:Village\b|\(V\)|Grama\b)", re.I)
PIN_RE = re.compile(r"\b(56[0-2])\s?(\d{3})\b")
SQM_TO_SQFT = 10.7639


def load_config() -> dict:
    return json.loads((ROOT / "config" / "areas.json").read_text())


def read_source(path: str | None) -> list[dict]:
    """Read the dataset from a local .csv/.csv.zip path, or download it."""
    if path:
        raw = Path(path).read_bytes()
    else:
        req = urllib.request.Request(SOURCE_URL, headers={"User-Agent": "blr-real-estate-tracker"})
        with urllib.request.urlopen(req, timeout=120) as resp:
            raw = resp.read()
    if raw[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            name = next(n for n in zf.namelist() if n.endswith(".csv"))
            raw = zf.read(name)
    csv.field_size_limit(sys.maxsize)
    return list(csv.DictReader(io.StringIO(raw.decode("utf-8"))))


def num(v: str):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return int(f) if f.is_integer() else round(f, 6)


def clean(v: str):
    v = (v or "").strip()
    return v or None


def build_hobli_index(cfg: dict) -> list[tuple[str, str, str | None, str]]:
    """(alias_lower, area_name, taluk_or_None, zone), longer aliases first."""
    idx = []
    for area, spec in cfg["hoblis"].items():
        for alias in spec["aliases"]:
            idx.append((alias.lower(), area, spec.get("taluk"), spec["zone"]))
    return sorted(idx, key=lambda t: -len(t[0]))


def find_hobli(address: str) -> str | None:
    found = HOBLI_RE.findall(address or "")
    return found[-1].strip(" .,-").title() if found else None


def match_area(hobli: str | None, taluk: str, index) -> tuple[str, str] | None:
    if not hobli:
        return None
    h = hobli.lower()
    for alias, area, area_taluk, zone in index:
        if h == alias or h.startswith(alias):
            if area_taluk and area_taluk != taluk:
                continue
            return area, zone
    return None


def match_keyword(address: str, cfg: dict) -> tuple[str, str] | None:
    text = (address or "").lower()
    for keyword, area in cfg.get("keywords", []):
        if keyword.lower() in text:
            return area, cfg["hoblis"][area]["zone"]
    return None


def find_village(address: str) -> str | None:
    m = VILLAGE_RE.search(address or "")
    if not m:
        return None
    stop = {"others", "other", "of", "at", "in", "and", "&", "situated", "off", "guntas", "the", "near"}
    words = m.group(1).split()
    while words and (words[0].lower() in stop or len(words[0].strip(".")) <= 1):
        words.pop(0)
    lowered = [w.lower() for w in words]
    if "and" in lowered:
        words = words[:lowered.index("and")]
    v = " ".join(words)
    return v.title() if len(v) > 2 else None


def find_pin(row: dict) -> str | None:
    for text in (row.get("project_pin_code"), row.get("project_address")):
        found = PIN_RE.findall(text or "")
        if found:
            return "".join(found[-1])
    return None


def short_status(s: str) -> str:
    s = (s or "").upper()
    for word in ("APPROVED", "WITHDRAWN", "REVOKED", "TRANSFERED"):
        if s.startswith(word):
            return "Transferred" if word == "TRANSFERED" else word.title()
    return s.title() or "Unknown"


def latest_completion(row: dict) -> str | None:
    dates = [row.get(k) for k in ("proposed_completion_date", "project_completion_date",
                                  "covid_19_extension_date", "section_6_extension_date",
                                  "further_extension_date")]
    dates = [d for d in dates if d and re.match(r"\d{4}-\d{2}-\d{2}", d)]
    return max(dates) if dates else None


def select(rows: list[dict], cfg: dict) -> tuple[list[dict], dict]:
    index = build_hobli_index(cfg)
    excluded = {h.lower() for h in cfg.get("exclude_hoblis", [])}
    bbox = cfg["bbox"]
    stats = {"in_taluks": 0, "excluded_hobli": 0, "outside_bbox": 0, "kept": 0}
    out = []
    for r in rows:
        taluk = (r.get("project_taluk") or "").strip()
        if taluk not in cfg["taluks"]:
            continue
        stats["in_taluks"] += 1
        addr = r.get("project_address") or ""
        hobli = find_hobli(addr)
        if hobli and hobli.lower() in excluded:
            stats["excluded_hobli"] += 1
            continue
        lat, lon = num(r.get("latitude")), num(r.get("longitude"))
        if lat and lon and not (bbox["min_lat"] <= lat <= bbox["max_lat"] and bbox["min_lon"] <= lon <= bbox["max_lon"]):
            stats["outside_bbox"] += 1
            continue
        matched = match_area(hobli, taluk, index) or match_keyword(addr, cfg)
        area, zone = matched if matched else (f"Other ({taluk})", cfg["taluks"][taluk])

        land = num(r.get("land_area_sqm"))
        units = num(r.get("total_units")) or num(r.get("total_units_from_listing"))
        plots = num(r.get("number_of_plots"))
        out.append({
            "id": r.get("project_id"),
            "reg_number": clean(r.get("reg_number")),
            "name": clean(r.get("project_name_full")) or clean(r.get("project_name")),
            "promoter": clean(r.get("promoter_name")),
            "type": clean(r.get("project_type")),
            "stage": clean(r.get("project_status")),
            "status": short_status(r.get("status")),
            "zone": zone,
            "area": area,
            "village": find_village(addr),
            "taluk": taluk,
            "pin": find_pin(r),
            "address": clean(addr),
            "lat": lat,
            "lon": lon,
            "registered": clean(r.get("registration_date")),
            "completion": latest_completion(r),
            "land_acres": round(land / 4046.86, 2) if land else None,
            "covered_sqft": round(num(r.get("covered_area_sqm")) * SQM_TO_SQFT) if num(r.get("covered_area_sqm")) else None,
            "units": units,
            "plots": plots,
            "project_cost": num(r.get("total_project_cost")),
            "authority": clean(r.get("approving_authority")),
            "complaints_project": num(r.get("complaints_against_project")),
            "complaints_promoter": num(r.get("complaints_against_promoter")),
            "work_done_pct": num(r.get("ongoing_work_completed_pct")),
            "delayed": (r.get("ongoing_delayed") or "").strip().upper() == "YES",
            "delay_months": num(r.get("ongoing_delay_months")),
        })
        stats["kept"] += 1
    out.sort(key=lambda p: (p["registered"] or ""), reverse=True)
    return out, stats


def main() -> int:
    src = sys.argv[1] if len(sys.argv) > 1 else None
    cfg = load_config()
    rows = read_source(src)
    projects, stats = select(rows, cfg)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "source": "karnataka-rera-projects by Vonter (ODbL 1.0), from the Karnataka RERA portal",
        "source_url": "https://github.com/Vonter/karnataka-rera-projects",
        "collected_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stats": {"source_rows": len(rows), **stats},
        "projects": projects,
    }, indent=1, ensure_ascii=False) + "\n")
    print(f"RERA: {len(rows)} rows in source, {stats}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
