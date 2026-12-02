# 틈 웹앱 (v0.2)

Vite + React + TypeScript로 다시 만든 시제품입니다. 핵심 아이디어는 그대로입니다.

- **편하게 / 가장 빠르게** 경로 비교: 허용 추가 시간(기본 15분) 안에서 혼잡도 → 환승 → 도보 → 시간 순으로 고르고, 혼잡도 정보가 없는 경로는 '여유'로 보지 않고 추천에서 뺍니다.
- **단계별 안내**: 걷기 → 승차 → 탑승·하차(정거장 수, 출구) → 환승 → 도착. 승차 단계에서 첫·다음 차량 카운트다운을 보여 줍니다.
- **칸별 착석 추천**: 일반석 빈자리 많은 칸 → 서 있는 승객 적은 칸. 노약자석·임산부석은 계산에 넣지 않습니다.
- **GPS 연동**: 안내 중 위치를 경로에 맞춰 보고, 같은 결과가 2번 연속 나오면 다음 단계 이동·경로 이탈(현재 위치에서 다시 찾기)·도착을 제안합니다. 정확도가 120m보다 나쁘면 판단하지 않고, 안내가 뒤로 가지 않습니다. 자동으로 단계를 바꾸지 않고 사용자가 누르게 합니다.

모든 경로·혼잡도·도착·좌석은 **합성 예시**입니다. 노선 이름(초록선, 간선 123 등)은 가상이고 선형은 개략선입니다.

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
src/
  domain/          화면과 무관한 순수 로직 (테스트 대상)
    types.ts       Place, Leg, Route, Congestion, ArrivalSnapshot, SeatingSnapshot
    recommend.ts   편하게/빠르게 추천, 경로 혼잡도(시간 가중 평균, 누락 시 null)
    guidance.ts    경로 → 안내 단계, GPS 위치 매칭·단계 제안·이탈·도착 판단
    arrivals.ts    절대 도착 시각 → 카운트다운/곧 도착/갱신 필요/정보 없음
    seating.ts     칸 순위, 추천 칸
    geo.ts         거리 계산
  data/
    provider.ts    TransitProvider 인터페이스 (장소 검색, 경로, 도착, 좌석)
    demo/          예시 장소 19곳과 결정적(seeded) 경로·도착·좌석 생성기
  hooks/           useGeolocation, useNow, useTransitData
  components/      MapView(Leaflet), SearchForm, RouteList, RouteDetail, GuidePanel …
```

### 실제 데이터로 바꾸기

`TransitProvider`를 구현한 새 공급자를 만들어 `App.tsx`의 `createDemoProvider()` 자리에 넣으면 됩니다. TMAP 등 비밀 키가 필요한 API는 브라우저에서 직접 부르지 말고 서버(프록시)를 거쳐야 합니다. 응답의 `source`를 `realtime`/`forecast`/`statistic`으로 정확히 채우면 화면의 '예시' 표시가 사라집니다.

## 위치와 지도

- 위치는 화면을 보는 동안에만 쓰고(`watchPosition`), 안내 종료·화면 해제 시 끕니다. 저장하거나 전송하지 않습니다.
- 지도는 Leaflet + OpenStreetMap 타일입니다. 타일 요청에는 보이는 지도 영역이 OpenStreetMap에 전달됩니다.
- 잠금 화면·백그라운드 추적과 하차 알림은 지원하지 않습니다. 실제 기기 검증이 필요합니다.
