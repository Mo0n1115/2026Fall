# 틈 웹앱 (v0.4)

Vite + React + TypeScript로 다시 만든 시제품입니다. 핵심 아이디어는 그대로입니다.

- **편하게 / 가장 빠르게** 경로 비교: 허용 추가 시간(기본 15분) 안에서 혼잡도 → 환승 → 도보 → 시간 순으로 고르고, 혼잡도 정보가 없는 경로는 '여유'로 보지 않고 추천에서 뺍니다.
- **단계별 안내**: 걷기 → 승차 → 탑승·하차(정거장 수, 출구) → 환승 → 도착. 승차 단계에서 첫·다음 차량 카운트다운을 보여 줍니다.
- **칸별 착석 추천**: 일반석 빈자리 많은 칸 → 서 있는 승객 적은 칸. 노약자석·임산부석은 계산에 넣지 않습니다.
- **검색은 버튼으로**: 접속하면 출발지·목적지만 채워 두고, '경로 찾기'를 눌러야 검색합니다(ODsay 하루 호출 한도 절약).
- **GPS 연동**: 안내 중 위치를 경로에 맞춰 보고, 같은 결과가 2번 연속 나오면 다음 단계 이동·경로 이탈(현재 위치에서 다시 찾기)·도착을 제안합니다. 정확도가 120m보다 나쁘면 판단하지 않고, 안내가 뒤로 가지 않습니다. 자동으로 단계를 바꾸지 않고 사용자가 누르게 합니다.

- **카카오맵**: 키가 있으면 카카오 지도와 실제 장소 검색(키워드 자동완성)을 씁니다. 키가 없거나 로드에 실패하면 OpenStreetMap 지도와 예시 역 19곳 검색으로 자동 전환합니다.
- **카카오맵 실제 경로 링크**: 카카오맵 웹 API에는 대중교통 길찾기가 없으므로, 선택한 출발지·목적지로 카카오맵 대중교통 길찾기(`map.kakao.com/link/by/traffic/…`)를 여는 버튼을 둡니다.

- **ODsay 실제 경로**: Netlify 서버 함수(`/api/route`)가 ODsay 키를 숨긴 채 대중교통 길찾기를 대신 호출합니다([배포 안내](../docs/netlify.md)). 노선, 방면, 정거장 수, 빠른 환승 위치, 하차 출구가 실제 데이터로 나옵니다. 실패하면 이유와 카카오맵 길찾기 링크를 보여 줍니다(지어낸 예시 경로로 대체하지 않습니다).

- **실시간 지하철 도착**: 서버 함수 `/api/arrivals/subway`가 서울시 실시간 지하철 도착정보를 가져오고, 경로의 노선·방면이 같은 열차만 골라 카운트다운(없으면 '전역 도착' 같은 안내 문구)을 보여 줍니다. 방면을 맞출 수 없으면 '정보 없음'으로 둡니다. 1분마다 갱신합니다.

- **탑승 열차 따라가기**: 승차 단계에서 '다음 단계'를 누르면 곧 도착하는 열차 번호를 기억하고, 탑승 중에는 `/api/position/subway`(서울시 실시간 열차위치)로 30초마다 그 열차의 현재 역을 찾아 "하차까지 N정거장", "다음 역에서 내리세요", "지금 내리세요"를 보여 줍니다(지원 기기에서는 진동). 지하에서 GPS가 안 잡혀도 동작합니다. 다른 열차를 탔으면 '다음 열차 탔어요', 모르면 '모름'으로 수동 안내로 돌아갑니다.

- **서울 버스 실시간 도착**: `/api/arrivals/bus`가 서울특별시 정류소정보조회(`getStationByUid`)로 승차 정류장의 도착 정보를 가져와, 경로에 나온 노선만 골라 보여 줍니다(여러 노선이면 노선 번호 표시). 버스의 실제 혼잡도(여유·보통·혼잡), 잔여좌석, 만차·막차도 표시합니다. 경기·인천 버스는 아직 예시입니다.

- **혼잡도 (편하게 추천의 근거)**: 지하철은 서울교통공사 혼잡도 통계(1~8호선, 평일/토/일 × 30분 단위, `public/data/subway-congestion.json`)로 구간을 지나는 시각의 역별 혼잡도를 평균합니다. 34% ≈ 좌석 만석이라 '앉아 갈 가능성'도 표시합니다. 출발 10분 안에 탈 버스는 지금 오는 버스의 실시간 혼잡도를 씁니다. 정보가 없는 구간(9호선, 신분당선, 나중에 탈 버스 등)은 평균에서 빼고 '일부 구간'으로 표시합니다. 데이터 갱신: `node scripts/build-congestion.mjs <원본 CSV> public/data/subway-congestion.json`.

- **실제 노선 모양**: 검색 결과의 지하철·버스 구간은 ODsay `loadLane`(`/api/lane`)으로 선로·도로 모양을 받아 그립니다. 검색당 한 번 부르며, 정류장을 모두 지나지 않는 모양은 버리고 정류장을 이은 선을 그대로 씁니다.
- **실제 보행 경로**: '안내 시작' 때 한 번 `/api/walk`가 ODsay 도보 길찾기(`searchWalkPathV2`)를 불러 걷기 구간을 실제 길로 그리고, 횡단보도 구간은 지도의 횡단보도가 보이도록 선을 비웁니다. 그 횡단보도 주변 신호도 함께 조회합니다. 역 안 환승은 제외하며, 못 받은 구간은 '직선 표시'라고 알립니다.
- **신호 잔여시간 (참고용)**: 안내 중 걷기 단계에서 `/api/signals`가 행정안전부 '교통안전 신호등 실시간 정보'로 근처 교차로(300m 안) 위치를 찾고, 방향별 보행 신호 상태와 남은 시간을 받아(서울은 T-Data의 가까운 4곳, 울산은 행정안전부 API) 15초보다 오래된 정보는 숨기고 지도에 배지로 띄웁니다(5초마다 갱신, 화면에서는 1초씩 감소). 제공기관 권고에 따라 '참고용 · 실제 신호를 보세요'를 함께 표시합니다.

칸별 좌석 추천은 아직 **합성 예시**입니다. 서버 함수가 없는 GitHub Pages 빌드에서는 경로도 예시입니다. 노선 이름(초록선, 간선 123 등)은 가상이고 선형은 개략선입니다. 예시 경로는 직선거리 200m~60km 사이에서만 만듭니다.

## 카카오맵 키 설정

1. [카카오 개발자 콘솔](https://developers.kakao.com/console/app)에서 앱을 만듭니다.
2. [앱] → [앱 설정] → [앱] → [플랫폼 키]에서 **JavaScript 키**를 고르고, JavaScript SDK 도메인에 다음을 등록합니다.
   - `https://mo0n1115.github.io` (배포 사이트)
   - `http://localhost:5173` (개발 서버), 필요하면 `http://localhost:4173` (미리보기)
3. 앱 설정에서 **카카오맵 사용 설정을 켭니다.** 꺼져 있으면 키와 도메인이 맞아도 SDK 로드가 실패하고 OpenStreetMap으로 대체됩니다. 실제로 이 설정이 빠져 실패한 적이 있습니다.
4. 배포: GitHub 저장소 Settings → Secrets and variables → Actions → **Variables**에 `KAKAO_MAP_KEY`로 JavaScript 키를 넣습니다. 다음 배포부터 적용됩니다.
5. 로컬: `web/.env.local`에 `VITE_KAKAO_MAP_KEY=키`를 적습니다(커밋되지 않음).

JavaScript 키는 페이지 소스에 그대로 보이는 공개용 키이며, 등록한 도메인에서만 동작합니다. REST API 키·Admin 키는 브라우저 코드에 넣지 않습니다.

## 실행

```bash
cd web
npm install
npm run dev      # 개발 서버
npm test         # 단위 테스트 (Vitest)
npm run build    # 타입 검사 + dist/ 빌드
```

## 구조

```
netlify/functions/ Netlify 서버 함수 (route: ODsay, subway·bus: 실시간 도착, position: 열차 위치, signals: 신호 잔여시간, health)
server/            서버 함수 공용 로직 (odsayProxy, subwayArrivals, subwayPosition, busArrivals)
src/
  domain/          화면과 무관한 순수 로직 (테스트 대상)
    types.ts       Place, Leg, Route, Congestion, ArrivalSnapshot, SeatingSnapshot
    recommend.ts   편하게/빠르게 추천, 경로 혼잡도(시간 가중 평균, 누락 시 null)
    guidance.ts    경로 → 안내 단계, GPS 위치 매칭·단계 제안·이탈·도착 판단
    trainTracking.ts 탑승 열차 위치 → 남은 정거장·하차 안내
    arrivals.ts    절대 도착 시각 → 카운트다운/곧 도착/갱신 필요/정보 없음
    seating.ts     칸 순위, 추천 칸
    subwayCongestion.ts 서울교통공사 통계 → 구간 혼잡도(방향·요일·시간대)
    geo.ts         거리 계산
  data/
    provider.ts    TransitProvider 인터페이스 (장소 검색, 경로, 도착, 좌석)
    demo/          예시 장소 19곳과 결정적(seeded) 경로·도착·좌석 생성기
    odsay/         ODsay 응답 → Route 변환, /api/route를 부르는 공급자
    realtime/      실시간 지하철·버스 도착 → 구간별 도착 정보(노선·방면 일치만)
  map/
    kakao.ts       카카오 SDK 로더(autoload=false, 10초 시간 제한), 장소 키워드 검색
    links.ts       카카오맵 대중교통 길찾기 링크
  hooks/           useGeolocation, useNow, useTransitData
  components/      MapView(카카오/OSM 전환), KakaoMapView, LeafletMapView(대체 시에만 로드),
                   PlaceInput(자동완성), SearchForm, RouteList, RouteDetail, GuidePanel …
```

### 실제 데이터로 바꾸기

`TransitProvider`를 구현한 새 공급자를 만들어 `App.tsx`의 `createDemoProvider()` 자리에 넣으면 됩니다. TMAP 등 비밀 키가 필요한 API는 브라우저에서 직접 부르지 말고 서버(프록시)를 거쳐야 합니다. 응답의 `source`를 `realtime`/`forecast`/`statistic`으로 정확히 채우면 화면의 '예시' 표시가 사라집니다.

## 위치와 지도

- 위치는 화면을 보는 동안에만 쓰고(`watchPosition`), 안내 종료·화면 해제 시 끕니다. 저장하지 않지만, 경로·보행 길 검색에는 출발·도착 좌표를, 안내 중 걷기 단계에는 현재 좌표를(신호 조회) 서버로 보냅니다.
- 지도는 카카오맵(대체: Leaflet + OpenStreetMap)입니다. 지도 타일 요청에는 보이는 지도 영역이, 장소 검색에는 검색어와 현재 위치(켜져 있으면 검색 기준점)가 카카오에 전달됩니다.
- 잠금 화면·백그라운드 추적과 하차 알림은 지원하지 않습니다. 실제 기기 검증이 필요합니다.
