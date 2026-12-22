"""Single-host Docker reservation experiment. Python 3.10+, standard library."""
import argparse
import json
import os
import re
import sqlite3
import subprocess
import sys
from pathlib import Path
from uuid import uuid4

NETWORK = "identity-lab"
LABEL = "lab.allocation"
POOL = [f"172.30.77.{i}" for i in range(17, 128)]


def connect(path, init=False):
    # Never silently start over if the ledger disappears.
    mode = "rwc" if init else "rw"
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=" + mode,
                         uri=True, timeout=10, isolation_level=None)
    db.row_factory = sqlite3.Row
    if init:
        db.execute("""CREATE TABLE IF NOT EXISTS leases (
            device TEXT PRIMARY KEY NOT NULL,
            ip TEXT NOT NULL UNIQUE,
            token TEXT NOT NULL UNIQUE,
            cid TEXT UNIQUE
        )""")
    return db


def reserve(db, device):
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM leases WHERE device=?", (device,)).fetchone()
        if row:
            return row, False
        used = {r["ip"] for r in db.execute("SELECT ip FROM leases")}
        ip = next((ip for ip in POOL if ip not in used), None)
        if ip is None:
            raise RuntimeError("pool exhausted")
        db.execute("INSERT INTO leases(device,ip,token) VALUES(?,?,?)",
                   (device, ip, uuid4().hex))
        return db.execute("SELECT * FROM leases WHERE device=?", (device,)).fetchone(), True


def docker(*args):
    return subprocess.run(["docker", *args], check=True, stdout=subprocess.PIPE,
                          text=True, timeout=60).stdout.strip()


def verify(db, row):
    name = "identity-" + row["device"]
    obj, = json.loads(docker("container", "inspect", name))
    cid = obj["Id"]
    endpoint = obj["NetworkSettings"]["Networks"][NETWORK]
    if (not re.fullmatch("[0-9a-f]{64}", cid)
            or obj["Name"] != "/" + name
            or (obj["Config"]["Labels"] or {}).get(LABEL) != row["token"]
            or row["cid"] not in (None, cid)
            or not obj["State"]["Running"]
            or endpoint["IPAddress"] != row["ip"]
            or (endpoint.get("IPAMConfig") or {}).get("IPv4Address") != row["ip"]):
        raise RuntimeError("identity, state or address mismatch")
    result = db.execute("""UPDATE leases SET cid=?
        WHERE device=? AND token=? AND ip=? AND (cid IS NULL OR cid=?)""",
        (cid, row["device"], row["token"], row["ip"], cid))
    if result.rowcount != 1:
        raise RuntimeError("reservation changed during inspection")
    print(row["device"], row["ip"], "verified", cid[:12])


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["init", "launch", "check", "list"])
    p.add_argument("device", nargs="?")
    p.add_argument("--db", type=Path, default=Path("lab.db"))
    p.add_argument("--crash", choices=["reserved", "started"])
    args = p.parse_args()
    if args.crash and args.action != "launch":
        p.error("--crash requires launch")
    if args.action in ("launch", "check"):
        if not re.fullmatch("[a-z][a-z0-9-]{0,30}", args.device or ""):
            p.error("use a short lowercase device name")
    elif args.device:
        p.error("unexpected device name")

    db = connect(args.db, args.action == "init")
    try:
        if args.action == "init":
            return
        if args.action == "list":
            for r in db.execute("SELECT * FROM leases ORDER BY rowid"):
                print(r["device"], r["ip"], r["cid"] or "pending")
            return
        if args.action == "launch":
            row, fresh = reserve(db, args.device)
            if fresh:
                if args.crash == "reserved":
                    os._exit(77)
                docker("run", "-d", "--name", "identity-" + args.device,
                       "--network", NETWORK, "--ip", row["ip"],
                       "--label", LABEL + "=" + row["token"],
                       "--restart", "unless-stopped",
                       "busybox:1.37", "sh", "-ec",
                       'mkdir /www && echo "$1" > /www/id && exec httpd -f -p 8080 -h /www',
                       "sh", args.device)
                if args.crash == "started":
                    os._exit(77)
        else:
            row = db.execute("SELECT * FROM leases WHERE device=?", (args.device,)).fetchone()
            if not row:
                raise RuntimeError("no reservation")
        verify(db, row)
    finally:
        db.close()


if __name__ == "__main__":
    try:
        main()
    except (OSError, sqlite3.Error, subprocess.SubprocessError, RuntimeError,
            KeyError, TypeError, ValueError) as exc:
        sys.exit(f"Check the host and ledger. No automatic release. {exc}")
