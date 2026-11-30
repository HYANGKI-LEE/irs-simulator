# IRS 시뮬레이터

https://hyangki-lee.github.io/irs-simulator/

IRS 거래의 예상 현금흐름을 기준금리 시나리오·CD-기준금리 스프레드별로 계산하는 정적 웹 페이지.
노란 칸(거래 조건·금통위 시나리오)을 바꾸면 바로 다시 계산된다.

## 구조

- `index.html`, `css/`, `js/app.js` — 화면
- `js/calc.js` — 계산 로직 (규칙은 파일 맨 위 주석)
- `tests/calc.test.js` — 회귀 테스트 (`node --test tests/calc.test.js`)
- `data/irs_data.xlsx` — 인포맥스 원본 (CD·CP, 금융채, IRS, 기준금리, FRA 일별)
- `data/rates.json` — 화면이 읽는 가벼운 파일 (전일 CD, 최신 IRS 커브, CD-기준금리 평균)
- `scripts/build_data.py` — xlsx → rates.json 변환

## 데이터 갱신

1. `data/irs_data.xlsx`를 새 파일로 교체
2. `python scripts/build_data.py`
3. 커밋·push → GitHub Pages 자동 반영

## 로컬 실행

```
python -m http.server 8511
```
→ http://localhost:8511
