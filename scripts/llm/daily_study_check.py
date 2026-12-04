"""Daily study check: a thin client of TripTap's GET /api/study/daily-options.

TripTap now does the work the old script did: it reads Renshuu (the key lives in TripTap Settings),
keeps the day-to-day history (no Obsidian file), and turns the load and new-word checks into
`signals`. This script only fetches the day and writes the same two files the old one did.

Usage: TRIPTAP_BASE=http://<host>:<port> python3 scripts/llm/daily_study_check.py
Needs `requests`. Renshuu's key, schedules and daily target are set in TripTap Settings.
"""
import json
import os
import time

import requests

# Both can be overridden from the environment (e.g. in the cron job).
CACHE_DIR = os.environ.get("STUDY_CACHE_DIR", os.path.expanduser("~/.hermes/profiles/jp-study-planner/cache"))
SUMMARY_JSON = os.path.join(CACHE_DIR, "daily_study_summary.json")
REPORT_MD = os.path.join(CACHE_DIR, "daily_study_report.md")
TRIPTAP_BASE = os.environ.get("TRIPTAP_BASE", "http://localhost:3000").rstrip("/")


def main():
    os.makedirs(CACHE_DIR, exist_ok=True)
    # Minutes behind UTC, like JavaScript's getTimezoneOffset() (New York in winter = 300).
    offset = (time.altzone if time.localtime().tm_isdst > 0 else time.timezone) // 60
    r = requests.get(f"{TRIPTAP_BASE}/api/study/daily-options",
                     params={"tzOffsetMinutes": offset, "limit": 10}, timeout=30)
    r.raise_for_status()
    day = r.json()

    md = [f"# Daily Study Check - {day['date']}\n"]
    md.append("## 🎯 Due exercises")
    md += [f"- [ ] {o['title']} ([open]({o['url']}))" for o in day["fixed"]["dueSheets"]] or ["- Nothing due."]

    goal = day["goals"]["main"]
    if goal:
        md.append(f"\n## 🧭 Main goal: {goal['title']} ({day['goalStatus']['streakDays']}-day streak)")

    rs = day.get("renshuu")
    if rs:
        md.append(f"\n## ⚡ Renshuu: {rs['todayVocab']}/{rs['dailyVocabTarget']} vocab today")
        md += [f"- **{s['name']}:** {s['dueToday']} due, {s['newToday']} new. [Study]({s['url']})"
               for s in rs["schedules"]]

    md.append("\n## 📋 Today's plan")
    md += [f"- [ ] {i['title']} ([open]({i['url']}))" for i in day["lineup"]["items"]] or ["- Nothing committed yet."]
    md.append("\n## 💡 Top options")
    md += [f"- {o['title']}: {'; '.join(x['detail'] for x in o['reasons'])} ([open]({o['url']}))"
           for o in day["options"][:5]]

    warnings = [s for s in day["signals"] if s["severity"] == "warn"]
    if warnings:
        md.append("\n## ⚠️ Attention Required")
        md += [f"- {s['message']}" for s in warnings]

    with open(REPORT_MD, "w") as f:
        f.write("\n".join(md))
    with open(SUMMARY_JSON, "w") as f:
        json.dump({"timestamp": day["date"], "renshuu": rs, "signals": day["signals"]}, f, ensure_ascii=False)
    print("Daily Study Check complete.")


if __name__ == "__main__":
    main()
