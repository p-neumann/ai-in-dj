"""8b Step B: inspect Serato's databases for a USB stick (throwaway spike, not part of the app).

Copies Serato's master.sqlite (+ -wal, -shm) and, if present, the stick's
<drive>/_Serato_/Library/location.sqlite (+ -wal, -shm) to a scratch folder,
opens the COPIES read-only, and prints what 8b needs: the location rows, and
the tracks whose portable_id mentions the test folder. Demo tracks only.
Never opens user_tokens.json or _Serato_Backup.

Run (PowerShell, in the repo root):
    python -I spikes\\serato\\windows\\usb_inspect.py D
"""
import os
import shutil
import sqlite3
import sys
import tempfile

DRIVE = (sys.argv[1] if len(sys.argv) > 1 else "D").rstrip(":\\/")
TEST_FOLDER = "CCDJ-Test"
DST = os.path.join(tempfile.gettempdir(), "ccdj-usb")
SOURCES = {
    "master": os.path.join(os.environ["LOCALAPPDATA"], "Serato", "Library", "master.sqlite"),
    "stick": f"{DRIVE}:\\_Serato_\\Library\\location.sqlite",
}


def copy_db(name, src):
    if not os.path.exists(src):
        return None
    folder = os.path.join(DST, name)
    os.makedirs(folder, exist_ok=True)
    for suffix in ("", "-wal", "-shm"):
        s, d = src + suffix, os.path.join(folder, os.path.basename(src) + suffix)
        if os.path.exists(s):
            shutil.copy2(s, d)
        elif os.path.exists(d):
            os.remove(d)
    path = os.path.join(folder, os.path.basename(src)).replace("\\", "/")
    return sqlite3.connect(f"file:{path}?mode=ro", uri=True)


def columns(con, table):
    return [r[1] for r in con.execute(f"PRAGMA table_info({table})")]


def show(con, sql, params=()):
    cur = con.execute(sql, params)
    names = [d[0] for d in cur.description]
    rows = cur.fetchall()
    print("  " + " | ".join(names))
    for r in rows:
        print("  " + " | ".join("" if v is None else str(v) for v in r))
    if not rows:
        print("  (none)")


def inspect(name, con):
    tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
    print(f"\n=== {name}: {len(tables)} tables ===")
    if "location" in tables:
        print("location rows:")
        show(con, "SELECT * FROM location")
    if "asset" in tables:
        cols = columns(con, "asset")
        print(f"asset rows: {con.execute('SELECT COUNT(*) FROM asset').fetchone()[0]}")
        wanted = [c for c in ("id", "location_id", "portable_id", "file_name", "is_missing") if c in cols]
        print(f"assets in {TEST_FOLDER}:")
        show(con, f"SELECT {', '.join(wanted)} FROM asset WHERE portable_id LIKE ?", (f"%{TEST_FOLDER}%",))
    else:
        print("tables:", ", ".join(tables))


def main():
    print(f"Stick folder on {DRIVE}: _Serato_ exists = {os.path.isdir(DRIVE + ':/_Serato_')}")
    if os.path.isdir(DRIVE + ":/_Serato_"):
        for root, dirs, files in os.walk(DRIVE + ":/_Serato_"):
            dirs[:] = [d for d in dirs if d != "_Serato_Backup"]
            for f in files:
                p = os.path.join(root, f)
                print(f"  {p}  ({os.path.getsize(p)} bytes)")
    for name, src in SOURCES.items():
        con = copy_db(name, src)
        if con is None:
            print(f"\n=== {name}: not found ({src}) ===")
            continue
        inspect(name, con)
        con.close()
    shutil.rmtree(DST, ignore_errors=True)


if __name__ == "__main__":
    main()
