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
import io
import json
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


def rows(folder: str, window: str) -> list[dict]:
    req = urllib.request.Request(f"{RAW}{folder}/{window}.csv", headers={"User-Agent": "prep-companies-script"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return list(csv.DictReader(io.StringIO(r.read().decode("utf-8-sig"))))


def main() -> None:
    tags: dict[int, list[str]] = {}
    for company, folder in FOLDERS.items():
        for r in rows(folder, "all"):
            tags.setdefault(int(r["ID"]), []).append(company)
    out = {
        "source": f"https://github.com/{REPO} (all.csv per company)",
        "fetched": datetime.date.today().isoformat(),
        "problems": {str(n): tags[n] for n in sorted(tags)},
    }
    (SITE / "lib/prepCompanies.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"wrote {len(tags)} problems", file=sys.stderr)

    if "--candidates" in sys.argv:
        have = {int(n) for n in re.findall(r"\[(\d+), \"", (SITE / "lib/prepRoadmap.ts").read_text())}
        for r in sorted(rows("google", "six-months"), key=lambda r: -float(r["Frequency %"].rstrip("%") or 0)):
            n = int(r["ID"])
            if n not in have and r["Difficulty"] in ("Medium", "Hard"):
                slug = r["URL"].rstrip("/").rsplit("/", 1)[-1]
                print("\t".join([str(n), slug, r["Title"], r["Difficulty"][0], r["Frequency %"]]))


if __name__ == "__main__":
    main()
