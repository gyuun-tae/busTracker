# busTracker — 광주 버스 추적

버스마다 **빠름 / 정시 / 늦음**을 색으로 표시하고, 다음에 올 버스가 빠를지 늦을지 예측하는 개인용 버스 앱.
광주의 모든 노선(TAGO 기준 367개)을 볼 수 있고, 그중 실시간 분석 노선 30, 57, 24, 08, 07, 788은 서버가 1분마다 조회해 빠름/정시/늦음을 판정한다.
나머지 노선은 API 할당량(일 1만 건) 때문에 앱에서 열어 보는 동안만 1분마다(또는 새로고침 시) 조회한다.

| 색 | 의미 |
|---|---|
| 🔵 파랑 | 빨리 오는 버스 |
| 🟢 초록 | 정시 버스 |
| 🔴 빨강 | 늦게 오는 버스 |
| 속이 빈 표시 | 아직 측정 구간이 적어 AI 모델 예측으로 표시 |

## 구조

```
공공데이터포털 (TAGO) ──▶ Cloudflare Worker (cron 1분) ──▶ D1 DB
                              │  수집 → 구간 시간 측정 → 레이블 → ETA 보정 → 모델 학습
                              └─▶ /api/*  +  PWA 정적 파일 (같은 주소)
                                        ├─ iPhone: Safari → 홈 화면에 추가
                                        └─ Android: EAS로 빌드한 APK 직접 설치
```

- `server/` — Cloudflare Worker + D1. 수집기, 정시성 레이블, ETA 보정, Naive Bayes 모델, 시뮬레이터.
- `app/` — Expo (React Native) 앱. 노선 목록, 실시간 지도(Leaflet/OSM), 노선도, 정류장 도착 정보, 통계.
- `docs/` — 14일 시뮬레이션 평가 결과.

## 로컬 실행 (API 키 없이 모의 데이터)

```powershell
cd app; npm install; $env:EXPO_PUBLIC_API_URL="same-origin"; npx expo export -p web
cd ..\server; npm install; npm run db:migrate:local; npm run dev
```

http://127.0.0.1:8787 에서 앱 + API가 함께 뜬다. 과거 데이터가 필요하면:

```powershell
Invoke-RestMethod -Method Post "http://127.0.0.1:8787/api/admin/backfill?hours=72"
```

테스트와 평가:

```powershell
cd server; npm test; npm run simulate
```

## 배포

1. 루트 `.env`에 공공데이터포털 **Decoding** 키: `DATA_GO_KR_KEY=...` (커밋되지 않음)
2. `cd server; npx wrangler login`
3. `npx wrangler d1 create bustracker` → 나온 `database_id`를 `wrangler.jsonc`에 넣기
4. `npm run db:migrate:remote`
5. 비밀값: `npx wrangler secret put DATA_GO_KR_KEY`, `npx wrangler secret put ADMIN_TOKEN`
6. 웹 빌드 후 배포: `cd ..\app; $env:EXPO_PUBLIC_API_URL="same-origin"; npx expo export -p web; cd ..\server; npm run deploy`
7. Android APK: `app/eas.json`의 `EXPO_PUBLIC_API_URL`을 workers.dev 주소로 바꾸고 아래 "APK 다시 빌드" 참고

### APK 다시 빌드

앱 화면을 바꾼 뒤 안드로이드에 반영하려면 APK를 새로 빌드해야 한다 (iPhone PWA는 `wrangler deploy`만으로 바로 반영).
EAS 프로젝트(`@yuntaeguk/bustracker`)와 서명 키는 Expo 서버에 저장돼 있어 명령 한 줄이면 된다.

```powershell
cd app; npm run build:apk
```

빌드는 Expo 서버에서 10~15분 걸리고, 끝나면 https://expo.dev/accounts/yuntaeguk/projects/bustracker/builds 에 설치 링크가 뜬다.
같은 서명 키로 빌드되므로 새 APK를 기존 앱 위에 그대로 설치(업데이트)할 수 있다.

## 노선·지역 추가

- 모든 노선은 cron이 1회에 8개씩 자동 등록(정류장 포함). 정류장 화면의 비분석 노선 도착시간은 TAGO **버스도착정보** API(별도 활용신청)를 쓴다.
- 실시간 분석 노선 추가: `POST /api/admin/routes` `{"regionId":"gwangju","routeNo":"1187"}` (헤더 `Authorization: Bearer <ADMIN_TOKEN>`), 또는 `server/src/config.ts`의 `trackedRouteNos`에 추가.
- 지역: `REGIONS`에 TAGO 도시코드와 지도 중심을 추가. 다른 데이터 소스는 `server/src/providers/`에 `TransitProvider`를 구현.

## 주요 설정 (`server/src/config.ts`, `wrangler.jsonc`)

| 항목 | 기본값 | 설명 |
|---|---|---|
| `BASELINE_MODE` | `bis` | 정시 기준. `bis` = 카카오맵·광주버스 앱과 같은 BIS 방식(직전 버스 3대 구간 소요시간 가중평균 → 평소 시간 → 2분), `nominal` = 정류장당 2분, `hybrid` = 쌓인 구간 이력 |
| `TUNING.bis` | 0.5/0.3/0.2, 20분 | BIS 기준의 가중치와 실시간 관측 유효시간 (`server/src/config.ts`) |
| `tolRatio` / `tolMinSec` | 15% / 60초 | 이 범위 안이면 정시 |
| `labelWindowSegs` | 8 | 최근 몇 구간으로 레이블을 정할지 |
| `modelMinTrips` | 20 | 모델이 예측을 시작하는 최소 운행 수 |
| `dailyBudgetPerOp` | 10000 | API 일일 호출 한도 (조회 간격 자동 조절) |
