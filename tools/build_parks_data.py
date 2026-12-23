#!/usr/bin/env python3
"""
Convert Park_list_11-12-2026.xlsx -> parks_data.json (zero external dependencies).

Run from the project root:
    python tools/build_parks_data.py

Reads:
    Park_list_11-12-2026.xlsx   (sheet: 'Park List', 1,045 parks)
    parks_data.json             (optional: used to carry over has_streetview by <=50m proximity)

Writes:
    parks_data.json             (normalized register consumed by script.js)
"""
import json
import math
import os
import re
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter

XLSX_PATH = "Park_list_11-12-2026.xlsx"
JSON_PATH = "parks_data.json"
MATCH_RADIUS_METERS = 50.0

# Ludhiana sanity bounding box (anything outside is flagged coords_valid=False)
LAT_MIN, LAT_MAX = 30.7, 31.1
LNG_MIN, LNG_MAX = 75.6, 76.1

# MCL-verified coordinate overrides for records with corrupted spreadsheet values
COORDINATE_OVERRIDES = {
    "MCL_0364": (30.89056, 75.78536),   # The Flower Dale Co
    "MCL_0417": (30.88023, 75.79263),   # Park. J. Block Lodhi
    "MCL_0528": (30.886498, 75.808611), # Park No-3 Opp.H.no-375
    "MCL_0531": (30.882849, 75.805019), # Park No-3 Opp.H.no-108
    "MCL_0962": (30.890289, 75.812070), # OPP. H.No 85 C-Block
}

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def col_index(cell_ref: str) -> int:
    m = re.match(r"([A-Z]+)", cell_ref or "")
    idx = 0
    for ch in (m.group(1) if m else ""):
        idx = idx * 26 + (ord(ch) - 64)
    return idx - 1


def read_xlsx_rows(path: str):
    with zipfile.ZipFile(path) as z:
        strings = []
        if "xl/sharedStrings.xml" in z.namelist():
            ss = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in ss.findall("m:si", NS):
                strings.append("".join(t.text or "" for t in si.findall(".//m:t", NS)))

        sheet_root = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
        rows = []
        for row in sheet_root.findall(".//m:sheetData/m:row", NS):
            cells = {}
            for c in row.findall("m:c", NS):
                idx = col_index(c.attrib.get("r", "A1"))
                t = c.attrib.get("t")
                v = c.find("m:v", NS)
                is_el = c.find("m:is", NS)
                if t == "inlineStr" and is_el is not None:
                    val = "".join(x.text or "" for x in is_el.findall(".//m:t", NS))
                elif v is None or v.text is None:
                    val = ""
                elif t == "s":
                    val = strings[int(v.text)]
                else:
                    val = v.text
                cells[idx] = val
            rows.append([re.sub(r"\s+", " ", str(cells.get(i, "")).strip()) for i in range(12)])
        return rows


def normalize_constituency(raw: str) -> str:
    k = raw.strip().lower()
    if k in ("atam nagar", "atam park"):
        return "Atam Nagar"
    if k in ("central", "ludhiana central"):
        return "Central"
    if k in ("south", "ludhiana south"):
        return "South"
    return raw.strip().title()


def normalize_maintained_by(raw: str):
    """Return (maintained_by_label, top_level_status)."""
    k = re.sub(r"[^a-z]", "", raw.lower())
    if k == "mcl":
        return "MCL", "Available"
    if k == "pmc":
        return "PMC", "PMC Managed"
    if k in ("foc", "freeofcost"):
        return "FOC", "Adopted"
    if k in ("notworking", "unattendent", "unattende", "nattende"):
        return "Unattended", "Available"
    if "underconstruc" in k:
        return "Under Construction", "Available"
    return raw.strip(), "Available"


def normalize_condition(raw: str) -> str:
    if not raw or not raw.strip():
        return "Not Recorded"
    k = raw.strip().lower()
    if k == "good":
        return "Good"
    if k == "better":
        return "Better"
    if k == "average":
        return "Average"
    if k == "bad":
        return "Bad"
    return raw.strip().title()


def fix_decimal_lng(lng: float) -> tuple[float, bool]:
    """Fix obvious missing-decimal longitudes such as 75917138 -> 75.917138."""
    if 75_000_000 <= lng <= 76_999_999:
        return lng / 1_000_000.0, True
    if 750_000 <= lng <= 769_999:
        return lng / 10_000.0, True
    return lng, False


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(math.sqrt(a))


def main():
    if not os.path.exists(XLSX_PATH):
        raise SystemExit(f"Missing source file: {XLSX_PATH}")

    # Load existing parks_data.json (if present) solely to carry over has_streetview
    prev_sites = []
    if os.path.exists(JSON_PATH):
        with open(JSON_PATH, encoding="utf-8") as f:
            data = json.load(f)
            if isinstance(data, list):
                prev_sites = [
                    s for s in data
                    if isinstance(s.get("lat"), (int, float))
                    and isinstance(s.get("lng"), (int, float))
                    and s.get("coords_valid", True)
                ]

    rows = read_xlsx_rows(XLSX_PATH)
    headers, data_rows = rows[0], rows[1:]
    print(f"Read {len(data_rows)} rows from {XLSX_PATH}")
    print(f"Headers: {headers}")

    records = []
    decimal_fixed = []
    invalid_coords = []
    raw_areas = []
    sv_matched = 0

    for row_num, r in enumerate(data_rows, start=2):
        if not any(r):
            continue

        sr_no = int(r[0])
        site_id = f"MCL_{sr_no:04d}"
        zone = r[1].upper()
        constituency = normalize_constituency(r[2])
        ward = int(r[3]) if r[3].isdigit() else None
        name = r[4]
        address = r[5] or ""

        # Coordinates
        lat_raw, lng_raw = r[6], r[7]
        lat = lng = None
        coords_valid = False
        if site_id in COORDINATE_OVERRIDES:
            lat, lng = COORDINATE_OVERRIDES[site_id]
            coords_valid = True
        else:
            try:
                lat = float(lat_raw)
                lng = float(lng_raw)
                lng_fixed, was_fixed = fix_decimal_lng(lng)
                if was_fixed:
                    decimal_fixed.append((site_id, name, lng_raw, lng_fixed))
                    lng = lng_fixed
                if LAT_MIN <= lat <= LAT_MAX and LNG_MIN <= lng <= LNG_MAX:
                    coords_valid = True
                    lat = round(lat, 6)
                    lng = round(lng, 6)
                else:
                    invalid_coords.append((site_id, name, lat_raw, lng_raw))
                    lat = round(lat, 6)
                    lng = round(lng, 6)
            except ValueError:
                invalid_coords.append((site_id, name, lat_raw, lng_raw))

        # Area (keep non-numeric raw values such as '2500U' untouched as area_raw)
        area_str = r[8]
        area_sqm = None
        area_raw = None
        try:
            area_sqm = round(float(area_str.replace(",", "")), 1)
        except ValueError:
            area_raw = area_str
            raw_areas.append((site_id, name, area_str))

        maintained_by, status = normalize_maintained_by(r[9])
        agency = r[10] or ""
        condition = normalize_condition(r[11])

        # Carry over has_streetview from nearest old site within 50 m
        has_sv = False
        if coords_valid and prev_sites:
            best_d = MATCH_RADIUS_METERS + 1.0
            best_sv = False
            for old in prev_sites:
                # Quick bounding-box pre-filter (~110 m)
                if abs(lat - old["lat"]) > 0.001 or abs(lng - old["lng"]) > 0.001:
                    continue
                d = haversine_m(lat, lng, old["lat"], old["lng"])
                if d < best_d:
                    best_d = d
                    best_sv = bool(old.get("has_streetview", False))
            if best_d <= MATCH_RADIUS_METERS:
                has_sv = best_sv
                sv_matched += 1

        records.append({
            "id": site_id,
            "sr_no": sr_no,
            "name": name,
            "address": address,
            "zone": zone,
            "constituency": constituency,
            "ward": ward,
            "area_sqm": area_sqm,
            "area_raw": area_raw,
            "lat": lat,
            "lng": lng,
            "coords_valid": coords_valid,
            "maintained_by": maintained_by,
            "agency": agency,
            "status": status,
            "condition": condition,
            "has_streetview": has_sv,
        })

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(records, f, ensure_ascii=False, indent=2)

    print(f"\nWrote {len(records)} records to {JSON_PATH}")
    print(f"  Decimal longitudes fixed : {len(decimal_fixed)}")
    for item in decimal_fixed:
        print(f"    {item[0]} {item[1]}: {item[2]} -> {item[3]:.6f}")
    print(f"  Outlier/invalid coords   : {len(invalid_coords)} (coords_valid=False)")
    for item in invalid_coords:
        print(f"    {item[0]} {item[1]}: lat={item[2]}, lng={item[3]}")
    print(f"  Non-numeric area_raw     : {len(raw_areas)}")
    for item in raw_areas:
        print(f"    {item[0]} {item[1]}: {item[2]!r}")
    print(f"  Street View matched <=50m: {sv_matched} (has_streetview=True: {sum(1 for x in records if x['has_streetview'])})")
    print(f"  Statuses                 : {Counter(x['status'] for x in records)}")
    print(f"  Maintained By            : {Counter(x['maintained_by'] for x in records)}")
    print(f"  Zones                    : {sorted(Counter(x['zone'] for x in records).items())}")
    print(f"  Constituencies           : {Counter(x['constituency'] for x in records).most_common()}")
    print(f"  Conditions               : {Counter(x['condition'] for x in records).most_common()}")
    print(f"  Wards count              : {len({x['ward'] for x in records if x['ward'] is not None})}")
    total_sqm = sum(x["area_sqm"] for x in records if x["area_sqm"] is not None)
    print(f"  Total numeric area       : {total_sqm:,.1f} sqm ({total_sqm / 4046.86:.1f} acres)")


if __name__ == "__main__":
    main()
