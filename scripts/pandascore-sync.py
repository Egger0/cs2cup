#!/usr/bin/env python3
"""Synchronize the next seven days of CS2 fixtures into a private JSON cache."""

import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import tempfile
import subprocess
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


API = "https://api.pandascore.co/csgo/matches/upcoming"
PUBLISH_URL = "https://cn.nbtesportsclub.online/api/pro-fixtures/sync"
PAGE_SIZE = 100
MAX_PAGES = 6


def instant(value):
    if not isinstance(value, str):
        return None
    try:
        timestamp = datetime.fromisoformat(value)
    except ValueError:
        return None
    return timestamp.astimezone(timezone.utc) if timestamp.tzinfo is not None else None


def fixture(row, start, end):
    if (row.get("tournament") or {}).get("tier") != "s":
        return None
    scheduled = instant(row.get("scheduled_at"))
    if not scheduled or not start < scheduled <= end:
        return None
    if row.get("match_type") != "best_of" or row.get("number_of_games") not in (1, 3, 5, 7, 9):
        return None

    teams = [
        item.get("opponent") or {}
        for item in row.get("opponents") or []
        if item.get("type") == "Team"
    ]
    if len(teams) != 2 or any(not team.get("id") or not team.get("name") for team in teams):
        return None

    return {
        "external_id": row["id"],
        "tier": "s",
        "league": (row.get("league") or {}).get("name"),
        "series": (row.get("serie") or {}).get("full_name"),
        "tournament": (row.get("tournament") or {}).get("name"),
        "scheduled_at": scheduled.isoformat(),
        "best_of": row["number_of_games"],
        "teams": [
            {"id": team["id"], "name": team["name"], "image_url": team.get("image_url")}
            for team in teams
        ],
    }


def fetch_page(token, page, start, end):
    query = urlencode({
        "page": page,
        "per_page": PAGE_SIZE,
        "sort": "scheduled_at,id",
        "range[scheduled_at]": f"{start.isoformat()},{end.isoformat()}",
    })
    request = Request(f"{API}?{query}", headers={"Accept": "application/json"})
    request.add_unredirected_header("Authorization", f"Bearer {token}")
    with urlopen(request, timeout=10) as response:
        body = response.read(4 * 1024 * 1024 + 1)
    if len(body) > 4 * 1024 * 1024:
        raise ValueError("PandaScore response exceeds the size limit")
    rows = json.loads(body)
    if not isinstance(rows, list) or len(rows) > PAGE_SIZE:
        raise ValueError("Unexpected PandaScore response")
    return rows


def snapshot(token, start, read_page=fetch_page):
    end = start + timedelta(days=7)
    fixtures = {}
    for page in range(1, MAX_PAGES + 1):
        rows = read_page(token, page, start, end)
        for row in rows:
            match = fixture(row, start, end)
            if match is not None:
                fixtures[match["external_id"]] = match
        if len(rows) < PAGE_SIZE:
            return {
                "source": "PandaScore",
                "synced_at": start.isoformat(),
                "fixtures": sorted(
                    fixtures.values(), key=lambda match: (match["scheduled_at"], match["external_id"])
                ),
            }
    raise ValueError("Fixture page limit exceeded; keeping the previous snapshot")


def write_snapshot(path, data):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as file:
        stage = Path(file.name)
        try:
            json.dump(data, file, ensure_ascii=False)
            file.write("\n")
            file.close()
            stage.replace(path)
        finally:
            stage.unlink(missing_ok=True)


def sign_file(path):
    credential_path = Path(os.environ["CREDENTIALS_DIRECTORY"]) / "fixture-signing.key"
    return subprocess.run(
        ["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(credential_path), "-in", str(path)],
        check=True, capture_output=True, timeout=5,
    ).stdout.hex()


def send_signed(url, data, signature, method, content_type):
    request = Request(url, data=data, method=method, headers={
        "Content-Type": content_type, "User-Agent": "CS2Cup-Fixture-Sync/1.0",
    })
    request.add_unredirected_header("X-Fixture-Signature", signature)
    with urlopen(request, timeout=12) as response:
        if response.status != 204 or response.geturl() != url:
            raise ValueError("Unexpected website response")


def publish_logos(path):
    teams = {
        team["id"]: team["image_url"]
        for fixture in json.loads(path.read_bytes())["fixtures"]
        for team in fixture["teams"]
        if team.get("image_url")
    }
    state = path.with_name("published-team-logos.json")
    try:
        published = json.loads(state.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        published = {}
    written = failed = 0
    active = {}
    for team_id, source in teams.items():
        url = urlsplit(source)
        if url.scheme != "https" or url.netloc != "cdn-api.pandascore.co":
            continue
        if not url.path.startswith(f"/images/team/image/{team_id}/"):
            continue
        version = hashlib.sha256(source.encode()).hexdigest()[:16]
        id_text = str(team_id)
        if published.get(id_text) == version:
            active[id_text] = version
            continue
        if written + failed >= 20:
            continue
        try:
            request = Request(source, headers={"User-Agent": "CS2Cup-Fixture-Sync/1.0"})
            with urlopen(request, timeout=8) as response:
                if response.geturl() != source:
                    raise ValueError("Unexpected logo redirect")
                content_type = response.headers.get_content_type()
                if content_type not in ("image/png", "image/jpeg", "image/gif", "image/webp"):
                    raise ValueError("Unexpected logo content type")
                data = response.read(512 * 1024 + 1)
            if not data or len(data) > 512 * 1024:
                raise ValueError("Invalid logo body")
            with tempfile.NamedTemporaryFile() as signed:
                signed.write(f"cs2cup-logo\n{team_id}/{version}\n{content_type}\n".encode())
                signed.write(data)
                signed.flush()
                signature = sign_file(Path(signed.name))
            url = f"https://cn.nbtesportsclub.online/api/pro-fixtures/logos/{team_id}/{version}"
            send_signed(url, data, signature, "PUT", content_type)
            active[id_text] = version
            written += 1
        except (URLError, OSError, ValueError, subprocess.SubprocessError):
            failed += 1
    write_snapshot(state, active)
    print(f"Team logos: {written} uploaded, {failed} pending")


def publish_snapshot(path):
    send_signed(PUBLISH_URL, path.read_bytes(), sign_file(path), "POST", "application/json")
    print("Published signed fixture snapshot to CS2Cup")
    publish_logos(path)

def self_test():
    now = datetime(2026, 12, 1, tzinfo=timezone.utc)
    match = {
        "id": 17, "scheduled_at": "2026-12-02T01:00:00Z",
        "match_type": "best_of", "number_of_games": 3,
        "league": {"name": "Example Cup"},
        "serie": {"full_name": "Season 1"},
        "tournament": {"name": "Finals", "tier": "s"},
        "opponents": [
            {"type": "Team", "opponent": {"id": 1, "name": "A"}},
            {"type": "Team", "opponent": {"id": 2, "name": "B"}},
        ],
    }
    pages = [[match] * PAGE_SIZE, [match, {**match, "id": 18, "opponents": []}]]
    result = snapshot("test", now, lambda _token, page, _start, _end: pages[page - 1])
    assert [row["external_id"] for row in result["fixtures"]] == [17]
    assert result["fixtures"][0]["tournament"] == "Finals"
    assert result["fixtures"][0]["teams"][1]["name"] == "B"
    assert fixture({**match, "scheduled_at": "2026-11-01T00:00:00Z"}, now, now + timedelta(days=7)) is None
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "fixtures.json"
        write_snapshot(path, result)
        assert json.loads(path.read_text(encoding="utf-8")) == result
    print("PandaScore sync self-test passed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("/var/lib/cs2cup-fixtures/fixtures.json"))
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    if args.publish:
        try:
            publish_snapshot(args.output)
        except HTTPError as error:
            raise SystemExit(f"Fixture publish HTTP {error.code}") from None
        except (URLError, TimeoutError, OSError, KeyError, ValueError, subprocess.SubprocessError) as error:
            raise SystemExit(f"Fixture publish failed ({type(error).__name__})") from None
        return
    if args.self_test:
        self_test()
        return
    token = os.environ.get("PANDASCORE_TOKEN", "").strip()
    if not token:
        raise SystemExit("PANDASCORE_TOKEN is missing")
    try:
        data = snapshot(token, datetime.now(timezone.utc).replace(microsecond=0))
        write_snapshot(args.output, data)
    except HTTPError as error:
        raise SystemExit(f"PandaScore HTTP {error.code}; previous snapshot kept") from None
    except (URLError, TimeoutError, OSError, ValueError, KeyError, TypeError) as error:
        raise SystemExit(f"PandaScore sync failed ({type(error).__name__}); previous snapshot kept") from None
    print(f"Synced {len(data['fixtures'])} upcoming fixtures")


if __name__ == "__main__":
    main()
