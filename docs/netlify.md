# Netlify 배포

틈은 Netlify에서 정적 사이트와 서버 함수(`web/netlify/functions/`)를 함께 배포한다. ODsay 키는 Netlify 환경변수에만 있고 브라우저·저장소·빌드 결과에 나오지 않는다. 빌드 설정은 저장소 루트의 `netlify.toml`에 있다.

```
브라우저 → https://<사이트>.netlify.app            (web/dist)
        → https://<사이트>.netlify.app/api/route  (route.mts → ODsay)
        → https://<사이트>.netlify.app/api/arrivals/subway?station=강남 (subway.mts → 서울시 실시간 도착)
        → https://<사이트>.netlify.app/api/position/subway?line=2호선 (position.mts → 서울시 실시간 열차위치)
        → https://<사이트>.netlify.app/api/arrivals/bus?arsId=02145 (bus.mts → 서울 버스 정류소 도착정보)
        → https://<사이트>.netlify.app/api/arrivals/bus?stationId=202000208 (bus.mts → 경기 2…, 인천 3…)
        → https://<사이트>.netlify.app/api/signals?lat=37.5232&lng=126.9714 (signals.mts → 신호등 실시간 정보, 참고용)
        → https://<사이트>.netlify.app/api/walk?loc=sx,sy,ex,ey (walk.mts → ODsay 도보 길찾기, ODSAY_API_KEY 공용)
        → https://<사이트>.netlify.app/api/health (키 설정 여부)
```

## 최초 설정

1. https://app.netlify.com 에 GitHub 계정으로 가입한다.
2. **Add new project → Import an existing project → GitHub** → `Mo0n1115/2026Fall` 저장소를 고른다(Netlify 앱에 저장소 접근 허용).
3. 배포 브랜치는 `main`. 빌드 설정은 `netlify.toml`이 채우므로(Base `web`, Build `npm run build`, Publish `dist`, Functions `netlify/functions`) 그대로 둔다.
4. **Environment variables** 추가:
   - `VITE_KAKAO_MAP_KEY` — 카카오 JavaScript 키. 공개용이므로 *Contains secret values* 를 **체크하지 않는다**(체크하면 빌드 결과에 포함된다는 이유로 빌드가 실패한다).
   - `ODSAY_API_KEY` — ODsay 키. *Contains secret values* 를 **체크**하고, 적용 범위(Scopes)에 **Functions** 가 포함되게 한다.
   - `SEOUL_SUBWAY_API_KEY` — 서울 열린데이터광장 **실시간 지하철** 인증키(도착정보·열차위치 공용). ODsay 키와 같은 방식(secret, Functions).
   - `DATA_GO_KR_API_KEY` — 공공데이터포털 **일반 인증키(Decoding)**. '서울특별시_정류소정보조회 서비스'와 '(전국 통합데이터) 교통안전 신호등 실시간 정보', '경기도_버스도착정보 조회', '인천광역시_도착정보 조회', '서울교통공사_빠른하차정보' 활용 승인 필요. 같은 방식(secret, Functions).
   - `TDATA_API_KEY` — 서울 T-Data(t-data.seoul.go.kr) 인증키, '(실시간) 신호제어기 신호정보 및 잔여시간 현시 정보 서비스' 활용 신청 필요. 서울 신호등용. 같은 방식(secret, Functions).
   - 각 값은 *Same value for all deploy contexts* 로 한 번만 넣으면 된다. Local development 칸에는 비밀 키를 넣지 않는다.
5. **Deploy**. 사이트 주소(예: `teum-xxxx.netlify.app`)를 확인한다. Site configuration → Change site name 으로 이름을 바꿀 수 있다(이름을 바꾸면 아래 등록도 새 주소로).
6. 도메인 등록:
   - 카카오 개발자 콘솔 → 플랫폼 키 → JavaScript SDK 도메인에 `https://<사이트>.netlify.app` 추가
   - ODsay 앱 URI에 `<사이트>.netlify.app` 추가 (프로토콜 없이)
7. `https://<사이트>.netlify.app/api/health` 가 `{"ok":true,"hasKey":true}` 인지 확인한다.

환경변수를 바꾼 뒤에는 Deploys → **Trigger deploy** 로 다시 배포해야 반영된다.

## 동작

- `main` 푸시는 본 사이트, 다른 브랜치·PR은 별도 미리보기 주소로 배포될 수 있다. 미리보기 주소는 카카오·ODsay에 등록되지 않았으므로 대체 동작(OSM·예시 경로)으로 보일 수 있다.
- `/api/route` 는 같은 사이트에서 온 브라우저 요청만 받는다(`Sec-Fetch-Site`). 브라우저 밖에서는 헤더를 위조할 수 있다.
- ODsay 응답은 기본적으로 저장하지 않는다. 이용약관 확인 후 환경변수 `ODSAY_CACHE_SECONDS` 로 같은 검색 재사용을 켤 수 있다.
- ODsay를 부르는 `/api/route`·`/api/walk`·`/api/lane`은 호출당 요금이 나갈 수 있어, 주소창에 직접 입력한 요청은 거부한다(틈 화면에서 보낸 요청만 허용). 헤더를 흉내 낸 호출까지 막지는 못한다.
- 서버 함수에는 고정 IP가 없어 ODsay URI 키를 쓰고, 요청에 사이트 주소를 Referer로 붙인다. ODsay가 거부하면 화면에 "경로 서버 오류" 와 함께 예시 경로가 표시된다.
- 무료 요금제는 크레딧 방식이다. 빌드·함수 호출·전송량이 크레딧을 쓰므로 사용량을 가끔 확인한다.

## 로컬 개발

`web/.env.local` (커밋되지 않음):

```
VITE_KAKAO_MAP_KEY=...
ODSAY_API_KEY=...
SEOUL_SUBWAY_API_KEY=...
DATA_GO_KR_API_KEY=...
```

`npm run dev` 가 같은 `/api/route` 를 제공한다(Netlify CLI 불필요). 카카오·ODsay에 `localhost:5173` 이 등록돼 있어야 한다.

## GitHub Pages

`.github/workflows/pages.yml` 은 서버 함수가 없는 정적 빌드(`VITE_TRANSIT_API=''`, 예시 경로)를 계속 배포한다. Netlify가 안정되면 워크플로를 삭제하고 Pages를 끌 수 있다.
