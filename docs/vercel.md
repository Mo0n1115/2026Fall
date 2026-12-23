# Vercel 배포

Netlify의 배포 크레딧 제한 때문에 Vercel로 옮긴다. 서버 코드(`web/server/`)는 같고, `web/api/`의 파일이 `/api/...` 경로가 된다. 설정은 `web/vercel.json`(함수 지역: 서울 `icn1`).

## 설정 순서

1. vercel.com → **Add New → Project** → 이 저장소를 가져오고 **Root Directory 를 `web`** 으로 지정한다.
2. 첫 배포 전에 **Environment Variables** 를 넣는다. 값은 저장소·채팅에 남기지 않는다.
   - `VITE_KAKAO_MAP_KEY` — 카카오 JavaScript 키(빌드 때 읽으며 화면에 포함되는 공개 키)
   - `ODSAY_API_KEY` — *Sensitive*, 적용 환경은 **Production 만**(미리보기 배포가 요금을 쓰지 않게)
   - `SEOUL_SUBWAY_API_KEY`, `DATA_GO_KR_API_KEY`, `TDATA_API_KEY` — *Sensitive* 로 저장
   - `ODSAY_REFERER` — ODsay에 등록한 주소 그대로(`https://<도메인>/`)
3. **Deploy**. `main` 푸시가 본 사이트 배포가 된다.
4. **Settings → Domains** 에서 도메인을 추가하고, 화면이 안내하는 DNS 레코드를 따른다.
5. 최종 도메인을 카카오 개발자 콘솔(JavaScript SDK 도메인)과 ODsay 콘솔(URI)에 등록한다. 미리보기 주소에서는 카카오 지도가 동작하지 않는다. ODsay는 `ODSAY_REFERER` 때문에 동작할 수 있어 키를 Production 에만 둔다.
6. 확인: `/api/health` 가 `hasKey: true`, 화면에서 '경로 찾기'가 실제 경로를 보여 준다.

## 이전 후

Netlify의 옛 사이트는 주소창 호출이 열린 버전으로 남는다. 새 사이트를 확인한 뒤 Netlify 프로젝트를 끄거나 삭제한다(또는 ODsay 키를 재발급해 Vercel에만 넣는다).
