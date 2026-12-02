# Vercel 배포

틈은 Vercel에서 정적 사이트와 서버 함수(`web/api/`)를 함께 배포한다. ODsay 키는 Vercel 환경변수에만 있고 브라우저·저장소·빌드 기록에 나오지 않는다.

```
브라우저 → https://<프로젝트>.vercel.app          (web/dist)
        → https://<프로젝트>.vercel.app/api/route (web/api/route.ts → ODsay)
```

## 최초 설정

1. https://vercel.com 에 GitHub 계정으로 가입하고, Vercel GitHub 앱이 `Mo0n1115/2026Fall` 저장소에 접근하도록 허용한다.
2. **Add New → Project → Import** 에서 `2026Fall` 저장소를 고른다.
3. **Root Directory** 를 `web` 으로 지정한다. Framework Preset은 Vite로 자동 인식된다(빌드 `npm run build`, 출력 `dist`).
4. **Environment Variables** (Production, Preview 모두):
   - `VITE_KAKAO_MAP_KEY` — 카카오 JavaScript 키 (공개용)
   - `ODSAY_API_KEY` — ODsay 키. **Sensitive** 로 저장한다.
5. **Deploy**. 배포 후 프로젝트 주소(예: `teum-xxxx.vercel.app`)를 확인한다.
6. 도메인 등록:
   - 카카오 개발자 콘솔 → 플랫폼 키 → JavaScript SDK 도메인에 `https://<프로젝트>.vercel.app` 추가
   - ODsay 앱의 URI에 `<프로젝트>.vercel.app` 추가 (프로토콜 없이)
7. `https://<프로젝트>.vercel.app/api/health` 가 `{"ok":true,"hasKey":true}` 인지 확인한다.

환경변수를 바꾼 뒤에는 Deployments에서 **Redeploy** 해야 반영된다.

## 동작

- 기본 브랜치(`main`) 푸시는 Production, 다른 브랜치는 Preview 주소로 배포된다. Preview 주소는 카카오·ODsay에 등록되지 않았으므로 카카오 지도·실제 경로가 대체 동작(OSM·예시 경로)으로 보일 수 있다.
- `/api/route` 는 같은 사이트에서 온 브라우저 요청만 받는다(`Sec-Fetch-Site`). 브라우저 밖에서는 헤더를 위조할 수 있으므로 한도가 빨리 줄면 Vercel Firewall 규칙을 추가한다.
- ODsay 응답은 기본적으로 저장하지 않는다. 이용약관 확인 후 `ODSAY_CACHE_SECONDS` 로 같은 검색 재사용을 켤 수 있다.
- ODsay URI 키를 서버에서 쓰기 위해 요청에 사이트 주소를 Referer로 붙인다. ODsay가 거부하면 화면에 "경로 서버 오류" 와 함께 예시 경로가 표시된다.

## 로컬 개발

`web/.env.local` (커밋되지 않음):

```
VITE_KAKAO_MAP_KEY=...
ODSAY_API_KEY=...
```

`npm run dev` 가 같은 `/api/route` 를 제공한다. 카카오·ODsay에 `localhost:5173` 이 등록돼 있어야 한다.

## GitHub Pages

`.github/workflows/pages.yml` 은 서버 함수가 없는 정적 빌드(`VITE_TRANSIT_API=''`, 예시 경로)를 계속 배포한다. Vercel이 안정되면 워크플로를 삭제하고 Pages를 끌 수 있다.
