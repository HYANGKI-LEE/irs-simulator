"""매일 데이터 업데이트 (Windows 작업 스케줄러 'IRS_Simulator_DailyUpdate': 평일 08:00 + 윈도우 로그온 때).

  1. data/irs_data.xlsx 를 인포맥스로 재조회 (refresh_excel.ps1, 임시 복사본에서 작업)
  2. 전 영업일 값이 CD·IRS·기준금리에 들어왔는지 확인 → 통과하면 data/irs_data.xlsx 교체
  3. scripts/build_data.py 로 data/rates.json · data/history.json 재생성
  4. data/rates.json · data/history.json 만 커밋·푸시 → GitHub Pages 반영
     (irs_data.xlsx 는 7MB라 PC에서만 갱신하고 GitHub에는 올리지 않음)

로그온 트리거 때문에 하루에 여러 번 불릴 수 있어서, 성공하면 logs/done_YYYYMMDD 표식을 남기고
표식이 있으면 (--force 가 아닌 한) 바로 끝낸다.
실패(인포맥스 미로그인, 재조회 실패, 전 영업일 미반영)하면 --retry-minutes 간격으로 --max-attempts 번까지 재시도,
끝까지 안 되면 exit 1 (파일은 건드리지 않음).

사용: python -X utf8 scripts/daily_update.py [--force] [--skip-excel] [--no-push] [--max-attempts 12] [--retry-minutes 10]
  --force       주말·완료 표식 무시
  --skip-excel  엑셀 재조회 없이 현재 irs_data.xlsx 로 rates.json 만 다시 만들기
  --no-push     커밋·푸시 생략
"""

import argparse
import datetime as dt
import json
import os
import shutil
import subprocess
import sys
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
_VENDOR = os.path.join(_HERE, "vendor")   # 작업 스케줄러는 Claude 앱에서 pip --user 로 깐 패키지를 못 봐서 vendor 사용
if os.path.isdir(_VENDOR) and _VENDOR not in sys.path:
    sys.path.insert(0, _VENDOR)
sys.path.insert(0, _HERE)

import openpyxl  # noqa: E402

import build_data  # noqa: E402

REPO = os.path.dirname(_HERE)
MASTER = os.path.join(REPO, "data", "irs_data.xlsx")
RATES = os.path.join(REPO, "data", "rates.json")
LOG_DIR = os.path.join(_HERE, "logs")
POWERSHELL = r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"
REFRESH_PS1 = os.path.join(_HERE, "refresh_excel.ps1")

TODAY = dt.date.today()
LOG_PATH = os.path.join(LOG_DIR, f"daily_{TODAY:%Y%m%d}.log")
DONE_MARK = os.path.join(LOG_DIR, f"done_{TODAY:%Y%m%d}")

# 전 영업일 값이 있어야 하는 핵심 시리즈: (시트, 열 번호(0=A), 이름)
REQUIRED = [
    ("Infomax_단기금리", 2, "CD91(금투협)"),
    ("Infomax_IRS", 3, "IRS 1년"),
    ("Info_기준금리", 1, "기준금리"),
]


def log(msg):
    line = f"{dt.datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(line, flush=True)
    os.makedirs(LOG_DIR, exist_ok=True)
    with open(LOG_PATH, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def prev_weekday(d):
    d -= dt.timedelta(days=1)
    while d.weekday() >= 5:
        d -= dt.timedelta(days=1)
    return d


def infomax_running():
    out = subprocess.run(["tasklist", "/FI", "IMAGENAME eq infomaxmain.exe"], capture_output=True).stdout
    return b"infomaxmain.exe" in out.lower()


def run_refresh(out_path):
    cmd = [POWERSHELL, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", REFRESH_PS1, "-Master", MASTER, "-Out", out_path]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for raw in p.stdout:
        line = raw.decode("cp949", errors="replace").rstrip()
        if line:
            log("  " + line)
    return p.wait()


def check_fresh(path, expected):
    """핵심 시리즈마다 expected 날짜 값이 있는지 확인."""
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        missing = []
        for sheet, col, name in REQUIRED:
            ws = wb[sheet]
            found = None
            for r in ws.iter_rows(min_row=4, values_only=True):
                d = r[0]
                if isinstance(d, dt.datetime):
                    d = d.date()
                if d == expected:
                    found = r[col] if col < len(r) else None
                    break
            ok = isinstance(found, (int, float))
            log(f"   {name}: {expected} = {found if ok else '없음'}")
            if not ok:
                missing.append(name)
        return not missing, missing
    finally:
        wb.close()


def swap_in(src, dst, backup=None):
    if backup and os.path.exists(dst):
        shutil.copyfile(dst, backup)
    for _ in range(5):
        try:
            os.replace(src, dst)
            return True
        except PermissionError:
            time.sleep(3)
    return False


def _git(*cmd):
    p = subprocess.run(["git", "-C", REPO, *cmd], capture_output=True)
    return p.returncode, (p.stdout + p.stderr).decode("utf-8", errors="replace").strip()


PUBLISH_FILES = ["data/rates.json", "data/history.json"]


def publish(as_of):
    _git("add", *PUBLISH_FILES)
    rc, out = _git("status", "--porcelain", "--", *PUBLISH_FILES)
    if not out.strip():
        log("  [배포] 데이터 변경 없음 - 커밋/푸시 생략")
        return
    rc, out = _git("commit", "-m", f"데이터 업데이트 ({as_of})", "--", *PUBLISH_FILES)
    if rc != 0:
        raise RuntimeError("git commit 실패: " + out[:200])
    rc, out = _git("push", "origin", "main")
    if rc != 0:
        raise RuntimeError("git push 실패: " + out[:300])
    log("  [배포] GitHub 푸시 완료")


def attempt(args, expected):
    work = os.path.join(os.environ.get("TEMP", os.path.dirname(MASTER)), "irs_data_daily.xlsx")
    if args.skip_excel:
        work = MASTER
        log("엑셀 재조회 생략(--skip-excel): 현재 irs_data.xlsx 사용")
    else:
        if not infomax_running():
            log("인포맥스(infomaxmain)가 실행 중이 아님 - 로그인 필요")
            return False
        rc = run_refresh(work)
        if rc != 0:
            log(f"엑셀 재조회 실패 (exit {rc})")
            return False
    log(f"전 영업일({expected}) 반영 확인")
    ok, missing = check_fresh(work, expected)
    if not ok:
        log(f"전 영업일 값 없음: {missing}")
        return False
    if not args.skip_excel:
        if not swap_in(work, MASTER, os.path.join(os.path.dirname(MASTER), "irs_data.prev.xlsx")):
            log("irs_data.xlsx 가 다른 프로그램(Excel)에서 열려 있어 교체 못함")
            return False
        log("irs_data.xlsx 교체 완료")
    build_data.main()
    as_of = json.load(open(RATES, encoding="utf-8"))["as_of"]
    if as_of < expected.isoformat():
        raise RuntimeError(f"rates.json 기준일 {as_of} < 전 영업일 {expected}")
    log(f"rates.json 재생성 (기준일 {as_of})")
    if not args.no_push:
        try:
            publish(as_of)
        except Exception as e:  # noqa: BLE001 - 푸시 실패가 데이터 갱신 성공을 뒤집지 않게
            log(f"WARNING: 배포 실패 (로컬 파일은 정상 갱신됨): {e}")
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--skip-excel", action="store_true")
    ap.add_argument("--no-push", action="store_true")
    ap.add_argument("--max-attempts", type=int, default=4)
    ap.add_argument("--retry-minutes", type=int, default=30)
    args = ap.parse_args()

    if TODAY.weekday() >= 5 and not args.force:
        log("주말이라 건너뜁니다")
        return 0
    if os.path.exists(DONE_MARK) and not args.force:
        log("오늘은 이미 업데이트 완료 - 건너뜁니다")
        return 0
    expected = prev_weekday(TODAY)
    log(f"=== 일일 업데이트 시작 (오늘 {TODAY}, 전 영업일 {expected}) ===")
    for n in range(1, args.max_attempts + 1):
        log(f"--- 시도 {n}/{args.max_attempts} ---")
        try:
            if attempt(args, expected):
                with open(DONE_MARK, "w", encoding="utf-8") as f:
                    f.write(f"{dt.datetime.now():%Y-%m-%d %H:%M:%S}")
                log("=== 완료 ===")
                return 0
        except Exception as e:  # noqa: BLE001
            log(f"ERROR: {type(e).__name__}: {e}")
        if n < args.max_attempts:
            log(f"{args.retry_minutes}분 후 재시도")
            time.sleep(args.retry_minutes * 60)
    log("=== 실패: 파일 미변경 ===")
    return 1


if __name__ == "__main__":
    sys.exit(main())
