#!/usr/bin/env python3
"""Regenerate lib/prepCompanies.json from a public company-wise LeetCode list.

Source: github.com/snehasishroy/leetcode-companywise-interview-questions
(LeetCode's own company tags, one folder per company, a CSV per time window,
with problem ids). Only the 8 companies the roadmap shows are kept.

    python3 scripts/prep_companies.py               # write lib/prepCompanies.json
    python3 scripts/prep_companies.py --candidates  # also print Google Medium/Hard
                                                    # problems not yet in the roadmap,
                                                    # most frequent in six months first
"""
import csv
import datetime
import http.client
import io
import json
import math
import re
import sys
import urllib.request
from pathlib import Path

REPO = "snehasishroy/leetcode-companywise-interview-questions"
RAW = f"https://raw.githubusercontent.com/{REPO}/master/"
FOLDERS = {
    "Google": "google", "Amazon": "amazon", "Microsoft": "microsoft", "Uber": "uber",
    "Atlassian": "atlassian", "Flipkart": "flipkart", "Walmart": "walmart-labs", "Adobe": "adobe",
}
SITE = Path(__file__).resolve().parent.parent


def freq(r: dict) -> float | None:
    try:  # a blank cell is 0; a missing column (None) or text does not parse
        return float(r.get("Frequency %").strip().rstrip("%") or 0)
    except (AttributeError, ValueError):
        return None


def rows(company: str, window: str) -> list[dict]:
    """The window's usable rows: all-digit ID, numeric frequency, non-empty Difficulty/URL/Title."""
    url = f"{RAW}{FOLDERS[company]}/{window}.csv"
    req = urllib.request.Request(url, headers={"User-Agent": "prep-companies-script"})
    try:  # OSError covers URLError/HTTPError, timeouts and resets; HTTPException a cut-off body
        with urllib.request.urlopen(req, timeout=60) as r:
            text = r.read().decode("utf-8-sig")
    except (OSError, http.client.HTTPException, UnicodeDecodeError) as e:
        sys.exit(f"{company}: could not fetch {url}: {e}")
    try:  # DictReader is lazy, so a malformed CSV (NUL byte, huge field) raises while iterating
        return [r for r in csv.DictReader(io.StringIO(text)) if usable(r)]
    except csv.Error as e:
        sys.exit(f"{company}: could not parse {url}: {e}")


def usable(r: dict) -> bool:
    s = r.get("ID")
    f = freq(r)
    return (isinstance(s, str) and s.strip().isascii() and s.strip().isdecimal()
            and f is not None and math.isfinite(f)
            and all(isinstance(r.get(k), str) and r[k].strip() for k in ("Difficulty", "URL", "Title")))


def add_tags(tags: dict[int, list[str]], company: str, got: list[dict]) -> None:
    """Tag each row's problem with company, once even if the CSV repeats an ID."""
    for r in got:
        lst = tags.setdefault(int(r["ID"]), [])
        if company not in lst:
            lst.append(company)


def main() -> None:
    tags: dict[int, list[str]] = {}
    for company in FOLDERS:
        got = rows(company, "all")
        if not got:
            sys.exit(f"{company}: no usable rows in all.csv; lib/prepCompanies.json not written")
        add_tags(tags, company, got)
    out = {
        "source": f"https://github.com/{REPO} (all.csv per company)",
        "fetched": datetime.date.today().isoformat(),
        "problems": {str(n): tags[n] for n in sorted(tags)},
    }
    (SITE / "lib/prepCompanies.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"wrote {len(tags)} problems", file=sys.stderr)

    if "--candidates" in sys.argv:
        have = {int(n) for n in re.findall(r"\[(\d+), \"", (SITE / "lib/prepRoadmap.ts").read_text())}
        for r in sorted(rows("Google", "six-months"), key=lambda r: -freq(r)):
            n = int(r["ID"])
            if n not in have and r["Difficulty"] in ("Medium", "Hard"):
                slug = r["URL"].rstrip("/").rsplit("/", 1)[-1]
                print("\t".join([str(n), slug, r["Title"], r["Difficulty"][0], r["Frequency %"]]))


if __name__ == "__main__":
    main()
