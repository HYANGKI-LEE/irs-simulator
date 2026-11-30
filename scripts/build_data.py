"""data/irs_data.xlsx → data/rates.json (웹 시뮬레이터가 읽는 가벼운 파일).

사용법:  python scripts/build_data.py
irs_data.xlsx를 새로 받으면 이 스크립트만 다시 돌리면 된다.

담는 것:
- cd: 금투협 최종호가 CD(91일물) 일별 (전일 CD 금리 자동 채우기, 엑셀 Main!C12와 같은 열)
- irs: 원화 IRS MID 종가 — 최신 커브 1개 (IRS금리 기본값용)
- spread_stats: 엑셀 sp추정 시트의 CD-기준금리 평균
    · 최근 3년: 기준일(데이터 마지막 날) 36개월 전 이후 (엑셀 H열)
    · 장기평균: 2013~2021 + 2023-03-21 이후 (레고랜드 기간 제외, 엑셀 G열)
    · 엑셀 sp추정처럼 CD는 'CD 4사평균 AAA' 열을 쓴다.

시트 헤더 주의: 2행 라벨이 한 칸 왼쪽(A열)에서 시작한다. 예) Infomax_IRS A2='6개월'이지만
실제 6개월 값은 B열. Infomax_단기금리도 A2='CD 4사평균'이 B열.
"""
from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "irs_data.xlsx"
OUT = ROOT / "data" / "rates.json"
START = date(2010, 1, 1)


def _d(v):
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    return None


def _num(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def read_series(ws, col_idx: int, first_row: int = 4) -> dict[date, float]:
    out = {}
    for r in ws.iter_rows(min_row=first_row, values_only=True):
        d = _d(r[0])
        if d is None or d < START or col_idx >= len(r):
            continue
        v = _num(r[col_idx])
        if v is not None:
            out[d] = v
    return out


def edate_back(d: date, months: int) -> date:
    import calendar
    m = d.month - 1 - months
    y = d.year + m // 12
    m = m % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def main():
    wb = openpyxl.load_workbook(SRC, read_only=True, data_only=True)

    cd = read_series(wb["Infomax_단기금리"], 2)      # C열: 금투협 최종호가 CD(91일물)
    cd4 = read_series(wb["Infomax_단기금리"], 1)     # B열: CD 4사평균 AAA (sp추정 E열)
    base = read_series(wb["Info_기준금리"], 1)

    ws_irs = wb["Infomax_IRS"]
    rows = list(ws_irs.iter_rows(min_row=1, max_row=3, values_only=True))
    names = rows[1]
    tenors = {}
    for i, n in enumerate(names):
        if not n:
            continue
        label = str(n).replace("원화 IRS 종합코드 ", "").strip()
        tenors[label] = max(i, 1)   # A2 라벨은 B열 값
    irs = {label: read_series(ws_irs, idx) for label, idx in tenors.items()}

    # 엑셀 sp추정: CD - 기준금리, 두 값이 모두 있는 날만
    last = max(cd)
    three_y = edate_back(last, 36)
    sp_recent, sp_long = [], []
    for d, c in cd4.items():
        b = base.get(d)
        if b is None:
            continue
        s = c - b
        if d > three_y:
            sp_recent.append(s)
        if (date(2013, 1, 1) <= d < date(2022, 1, 1)) or d > date(2023, 3, 21):
            sp_long.append(s)

    def to_pairs(series):
        ks = sorted(series)
        return {"d": [k.isoformat() for k in ks], "v": [round(series[k], 4) for k in ks]}

    out = {
        "as_of": last.isoformat(),
        "cd": to_pairs(cd),
        "irs": {k: {"date": max(v).isoformat(), "value": v[max(v)]} for k, v in irs.items() if v},
        "spread_stats": {
            "recent3y": round(sum(sp_recent) / len(sp_recent), 4) if sp_recent else None,
            "recent3y_from": three_y.isoformat(),
            "longrun": round(sum(sp_long) / len(sp_long), 4) if sp_long else None,
        },
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}  ({OUT.stat().st_size/1024:.0f} KB)  as_of={last}")
    print("spread_stats", out["spread_stats"])
    print("irs", {k: v["value"] for k, v in out["irs"].items()})


if __name__ == "__main__":
    main()
