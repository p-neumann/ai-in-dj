"""Check 2 rehearsal on Windows Serato DJ Lite (throwaway spike, not part of the app).

Does the same as the snapshot command Mike pastes on the call:
copy Serato's master.sqlite (+ -wal, -shm) to a scratch folder, open the COPY
read-only, and print the last 4 deck loads (no song names).

Run (PowerShell, in the repo root):
    python -I spikes\\serato\\windows\\check2_rehearsal.py
Run it again after every action in Serato (load deck 1, load deck 2, play, eject...).
"""
import datetime
import os
import shutil
import sqlite3
import sys
import tempfile

SRC = os.path.join(os.environ["LOCALAPPDATA"], "Serato", "Library")
DST = os.path.join(tempfile.gettempdir(), "ccdj-check")
# How many of the newest rows to show (default 4, like the call). Optional argument.
LIMIT = int(sys.argv[1]) if len(sys.argv) > 1 else 4


def main():
    os.makedirs(DST, exist_ok=True)
    for suffix in ("", "-wal", "-shm"):
        src = os.path.join(SRC, "master.sqlite" + suffix)
        dst = os.path.join(DST, "master.sqlite" + suffix)
        if os.path.exists(src):
            shutil.copy2(src, dst)
        elif os.path.exists(dst):
            os.remove(dst)  # Serato closed: don't reuse an old -wal/-shm

    uri = "file:" + os.path.join(DST, "master.sqlite").replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    # Same query as the snapshot command in phase-8-pro-checks.md, Part B.
    rows = con.execute(
        "SELECT id, deck, device, time(start_time,'unixepoch','localtime') AS started, "
        "CASE end_time WHEN -1 THEN '-1 (on deck)' "
        "ELSE time(end_time,'unixepoch','localtime') END AS ended "
        "FROM history_entry ORDER BY id DESC LIMIT ?",
        (LIMIT,),
    ).fetchall()
    con.close()

    print(f"Snapshot at {datetime.datetime.now():%H:%M:%S}")
    print(f"{'id':<4}  {'deck':<4}  {'device':<10}  {'started':<8}  ended")
    print(f"{'--':<4}  {'----':<4}  {'-' * 10}  {'-' * 8}  {'-' * 12}")
    for r_id, deck, device, started, ended in rows:
        print(f"{r_id!s:<4}  {deck!s:<4}  {device!s:<10}  {started!s:<8}  {ended}")
    if not rows:
        print("(no rows yet: load a track on a deck and run again)")


if __name__ == "__main__":
    main()
