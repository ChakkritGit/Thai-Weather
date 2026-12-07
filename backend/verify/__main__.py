"""Command line: ``python -m verify {collect,observe,push,score,loop}``.

``loop`` is what the ``verify`` compose service runs: every 15 min it pulls
fresh observations, feeds the non-hold-out ones to the app's station correction
(``THWX_VERIFY_PUSH=false`` disables that), archives the newest forecast run and,
at most hourly, rewrites the report.  Each step is isolated so a transient failure (API restarting, IEM down) never
kills the loop.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx

from app.core import memory

from . import calibrate as calibrate_mod
from . import collect as collect_mod
from . import db, holdout, observe, score, stations
from . import mlp as mlp_mod
from . import push as push_mod
from . import rainmlp as rainmlp_mod
from . import tempbias as tempbias_mod

log = logging.getLogger("verify")

USER_AGENT = "thai-weather-hd-verify"
DEFAULT_API = "http://localhost:8000"
SCORE_EVERY_S = 3600.0  # the loop runs every few minutes, the report only needs hourly refreshes
CALIBRATE_EVERY_S = 86400.0  # the chance-of-rain calibration is refitted once a day
FALSY = ("0", "false", "no", "off", "")


def data_dir() -> Path:
    return Path(os.environ.get("THWX_DATA_DIR") or "var") / "verification"


def db_path() -> Path:
    return data_dir() / "verify.sqlite"


def _client(base_url: str | None = None) -> httpx.Client:
    kwargs = {"base_url": base_url} if base_url else {}
    return httpx.Client(timeout=60.0, headers={"User-Agent": USER_AGENT}, follow_redirects=True, **kwargs)


def _date(s: str) -> datetime:
    return datetime.strptime(s, "%Y-%m-%d").replace(tzinfo=UTC)


def _api_url(args: argparse.Namespace) -> str:
    return args.api or os.environ.get("THWX_VERIFY_API") or DEFAULT_API


def run_collect(conn, args: argparse.Namespace) -> str | None:
    with _client() as ext, _client(_api_url(args)) as api:
        stations.ensure(conn, ext)
        if args.no_baseline:
            return collect_mod.collect(conn, api, None, include_demo=args.include_demo)
        return collect_mod.collect(conn, api, ext, include_demo=args.include_demo)


def run_observe(conn, args: argparse.Namespace) -> int:
    if args.csv:
        return observe.import_csv(conn, args.csv)
    with _client() as ext:
        stations.ensure(conn, ext)
        holdout.ensure(conn)
        return observe.fetch_iem(conn, ext, _date(args.since) if args.since else None)


def run_push(conn, args: argparse.Namespace) -> int:
    holdout.ensure(conn)
    with _client(_api_url(args)) as api:
        return push_mod.push(conn, api, os.environ.get("THWX_ADMIN_TOKEN") or None)


def run_score(conn, args: argparse.Namespace) -> str:
    until = datetime.now(UTC)
    if args.since:
        since = _date(args.since)
    else:
        since = until - timedelta(days=args.days)
    report = score.score(conn, since, until)
    md = score.render_markdown(report)
    out = Path(args.out) if args.out else data_dir() / "report.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(md, encoding="utf-8")
    # the same numbers as data for the site's /verification page, plus what the forecast has learned
    data = {
        **score.to_json(report),
        "generated": until.isoformat(timespec="minutes"),
        "learning": learning_status(conn),
    }
    tmp = out.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    tmp.replace(out.with_suffix(".json"))
    return md


def learning_status(conn=None) -> dict:
    root = Path(os.environ.get("THWX_DATA_DIR") or "var")
    from app.downscale import calibration as pop_cal
    from app.downscale import tempbias as tb

    pop = pop_cal.load(root)
    bias = tb.load(root)
    return {
        "pop_calibration": {
            **pop.record(),
            "events": pop.events,
            "brier_raw": pop.brier_raw,
            "brier_cal": pop.brier_cal,
            "identity": pop.identity,
        },
        "temp_bias": bias.record() if bias.stations else None,
        "temp_mlp": mlp_mod.load_status(root),
        "rain_mlp": rainmlp_mod.load_status(root),
        # run history and the latest learning curve per network, for the site's MLP page
        "mlp": {k: db.mlp_history(conn, k) for k in ("temp", "rain")} if conn is not None else None,
    }


# Lines the trainers log; the status file only keeps the latest run, so older runs come from the log.
_LOG_TS = r"(?P<ts>\d{4}-\d\d-\d\d \d\d:\d\d):\d\d[,.]\d+ \w+ verify\.(?P<kind>mlp|rainmlp): (?:mlp|rainmlp): "
_NUM = r"(\d+(?:\.\d+)?)"
_LOG_RES = [
    (
        re.compile(_LOG_TS + r"waiting for data \((?P<a>\d+)/\d+ (?P<unit>pairs|rain hours), (?P<days>\d+)/\d+ days\)"),
        "wait",
    ),
    (re.compile(_LOG_TS + rf"not used \(MAE raw {_NUM}, hourly {_NUM}, mlp {_NUM}\)"), "temp_no"),
    (re.compile(_LOG_TS + rf"active \(MAE raw {_NUM}, hourly {_NUM}, mlp {_NUM}, (\d+) epochs\)"), "temp_on"),
    (re.compile(_LOG_TS + rf"not used \(Brier raw {_NUM}, logistic {_NUM}, mlp {_NUM}\)"), "rain_no"),
    (re.compile(_LOG_TS + rf"active \(Brier raw {_NUM}, logistic {_NUM}, mlp {_NUM}, (\d+) epochs\)"), "rain_on"),
]
_REASON = {"temp": "does not beat the hourly bias yet", "rain": "does not beat the logistic calibration yet"}


def parse_mlp_log_line(line: str) -> tuple[str, dict] | None:
    """(kind, status) for one trainer log line, or None. Fields the line lacks stay None."""
    for rx, what in _LOG_RES:
        m = rx.search(line)
        if not m:
            continue
        kind = "rain" if m["kind"] == "rainmlp" else "temp"
        at = datetime.strptime(m["ts"], "%Y-%m-%d %H:%M").replace(tzinfo=UTC)  # log times are UTC
        st = {
            "fitted_at": at.isoformat(timespec="minutes"),
            "active": what.endswith("_on"),
            "reason": None,
            "pairs": None,
            "days": None,
            "events": None,
            "metrics": None,
        }
        if what == "wait":
            st["reason"] = "waiting for data"
            st["days"] = int(m["days"])
            st["events" if m["unit"] == "rain hours" else "pairs"] = int(m["a"])
            return kind, st
        g = m.groups()[-4:] if what.endswith("_on") else m.groups()[-3:]
        names = (
            ("mae_raw", "mae_hourly_bias", "mae_mlp")
            if kind == "temp"
            else ("brier_raw", "brier_logistic", "brier_mlp")
        )
        st["metrics"] = {n: float(v) for n, v in zip(names, g, strict=False)}
        if what.endswith("_on"):
            st["metrics"]["epochs"] = int(g[3])
        else:
            st["reason"] = _REASON[kind]
        return kind, st
    return None


def run_mlp_backfill(conn, lines) -> int:
    """Insert the runs found in trainer log lines; rows already there are kept. Returns rows added."""
    before = conn.total_changes
    for line in lines:
        parsed = parse_mlp_log_line(line)
        if parsed:
            db.record_mlp_run(conn, parsed[0], parsed[1], replace=False)
    return conn.total_changes - before


def run_calibrate(conn, args: argparse.Namespace):
    root = Path(os.environ.get("THWX_DATA_DIR") or "var")
    return calibrate_mod.refit(conn, root, days=getattr(args, "window_days", calibrate_mod.WINDOW_DAYS))


def run_tempbias(conn, args: argparse.Namespace):
    root = Path(os.environ.get("THWX_DATA_DIR") or "var")
    return tempbias_mod.refit(conn, root, days=getattr(args, "window_days", tempbias_mod.WINDOW_DAYS))


def run_mlp(conn, args: argparse.Namespace):
    root = Path(os.environ.get("THWX_DATA_DIR") or "var")
    return mlp_mod.refit(conn, root)


def run_rainmlp(conn, args: argparse.Namespace):
    root = Path(os.environ.get("THWX_DATA_DIR") or "var")
    return rainmlp_mod.refit(conn, root)


def run_loop(conn, args: argparse.Namespace) -> None:
    interval = max(1.0, args.interval_min) * 60.0
    score_args = argparse.Namespace(since=None, days=args.days, out=None)
    push_on = os.environ.get("THWX_VERIFY_PUSH", "true").strip().lower() not in FALSY
    last_score = float("-inf")
    last_calibrate = float("-inf")
    while True:
        steps = [("observe", lambda: run_observe(conn, argparse.Namespace(csv=None, since=None)))]
        if push_on:
            steps.append(("push", lambda: run_push(conn, args)))
        steps.append(("collect", lambda: run_collect(conn, args)))
        if time.monotonic() - last_calibrate >= CALIBRATE_EVERY_S:
            steps.append(("calibrate", lambda: run_calibrate(conn, args)))
            steps.append(("tempbias", lambda: run_tempbias(conn, args)))
            steps.append(("mlp", lambda: run_mlp(conn, args)))
            steps.append(("rainmlp", lambda: run_rainmlp(conn, args)))
            last_calibrate = time.monotonic()
        if time.monotonic() - last_score >= SCORE_EVERY_S:
            steps.append(("score", lambda: run_score(conn, score_args)))
            last_score = time.monotonic()
        for name, step in steps:
            try:
                step()
            except httpx.TransportError as exc:
                # the API restarting or an upstream away: the next round retries, one line is enough
                log.warning("%s failed; continuing: %s: %s", name, exc.__class__.__name__, exc)
            except Exception:
                log.exception("%s failed; continuing", name)
        # the fits and scores free large arrays; without this the loop would hold their peak while it sleeps
        memory.release()
        time.sleep(interval)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="python -m verify", description="Forecast verification against station observations"
    )
    sub = p.add_subparsers(dest="cmd", required=True)

    c = sub.add_parser("collect", help="archive the latest forecast run at the station points")
    c.add_argument("--api", help=f"thai-weather API base URL (env THWX_VERIFY_API, default {DEFAULT_API})")
    c.add_argument("--no-baseline", action="store_true", help="skip the Open-Meteo baseline request")
    c.add_argument("--include-demo", action="store_true", help="also archive demo runs (testing only)")

    o = sub.add_parser("observe", help="fetch IEM METAR observations or import a CSV")
    o.add_argument("--since", help="start date YYYY-MM-DD (default: incremental)")
    o.add_argument("--csv", help="import station_id,time,lat,lon,elevation,t2m[,rain_1h] instead of fetching")

    pu = sub.add_parser("push", help="send the latest METAR temperatures of non-hold-out stations to the API")
    pu.add_argument("--api", help=f"thai-weather API base URL (env THWX_VERIFY_API, default {DEFAULT_API})")

    s = sub.add_parser("score", help="print and write the verification report")
    s.add_argument("--days", type=int, default=30, help="look back N days (default 30)")
    s.add_argument("--since", help="start date YYYY-MM-DD (overrides --days)")
    s.add_argument("--out", help="report path (default <data>/verification/report.md)")

    ca = sub.add_parser("calibrate", help="refit the chance-of-rain calibration the next forecast runs use")
    ca.add_argument("--window-days", type=int, default=calibrate_mod.WINDOW_DAYS, help="rolling window (default 30)")

    tb = sub.add_parser(
        "tempbias", help="refit the stations' temperature bias by hour that the next forecast runs subtract"
    )
    tb.add_argument("--window-days", type=int, default=tempbias_mod.WINDOW_DAYS, help="rolling window (default 30)")

    sub.add_parser(
        "rainmlp", help="train the chance-of-rain network; it switches itself on once it beats the calibration"
    )
    sub.add_parser(
        "mlp", help="train the temperature neural network; it switches itself on once it beats the hourly bias"
    )

    sub.add_parser("mlp-backfill", help="read trainer log lines on stdin and add the past runs to the MLP history")

    lp = sub.add_parser("loop", help="observe + push + collect (+ hourly score, daily calibrate) forever")
    lp.add_argument("--interval-min", type=float, default=15.0)
    lp.add_argument("--days", type=int, default=30, help="report window in days")
    lp.add_argument("--api", help=f"thai-weather API base URL (env THWX_VERIFY_API, default {DEFAULT_API})")
    lp.add_argument("--no-baseline", action="store_true")
    lp.add_argument("--include-demo", action="store_true")
    return p


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    args = build_parser().parse_args(argv)
    conn = db.connect(db_path())
    try:
        if args.cmd == "collect":
            run_id = run_collect(conn, args)
            print(f"archived {run_id}" if run_id else "nothing to archive")
        elif args.cmd == "observe":
            print(f"{run_observe(conn, args)} observation rows written")
        elif args.cmd == "push":
            print(f"{run_push(conn, args)} observations accepted")
        elif args.cmd == "score":
            print(run_score(conn, args))
        elif args.cmd == "calibrate":
            cal = run_calibrate(conn, args)
            print(
                f"a={cal.a:.3f} b={cal.b:.3f} from {cal.pairs} hours ({cal.events} wet)"
                + (" – identity, not enough data" if cal.identity else "")
            )
        elif args.cmd == "rainmlp":
            st = run_rainmlp(conn, args)
            print(json.dumps({k: st.get(k) for k in ("active", "reason", "pairs", "events", "days", "metrics")}))
        elif args.cmd == "mlp":
            st = run_mlp(conn, args)
            print(json.dumps({k: st.get(k) for k in ("active", "reason", "pairs", "days", "metrics")}))
        elif args.cmd == "mlp-backfill":
            print(f"{run_mlp_backfill(conn, sys.stdin)} MLP runs added")
        elif args.cmd == "tempbias":
            rec = run_tempbias(conn, args).record()
            print(f"{rec['pairs']} pairs, {rec['stations']} stations, mean |bias| {rec['mean_abs']:.2f} °C")
        else:
            run_loop(conn, args)
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
