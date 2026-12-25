# GitHub Pages 예시 버전

> 실제 서비스는 [teum.m0on1115.com](https://teum.m0on1115.com/)입니다. 이 문서는 서버 없이 화면만 보여 주는 예시 버전을 다룹니다.

GitHub Pages에는 서버 함수가 없어 실제 경로, 실시간 정보, 로그인, 알림이 동작하지 않습니다. 예시 장소와 예시 경로로 화면 흐름만 확인할 수 있습니다.

`main`에 `web/` 변경을 올리면 [`pages.yml`](../.github/workflows/pages.yml)이 테스트와 빌드를 거쳐 자동으로 배포합니다.

## 설정

1. 저장소의 **Settings → Pages**에서 Source를 **GitHub Actions**로 고릅니다.
2. 카카오맵을 쓰려면 **Settings → Secrets and variables → Actions → Variables**에 `KAKAO_MAP_KEY`(카카오 JavaScript 키)를 넣고, 카카오 개발자 콘솔의 JavaScript SDK 도메인에 `https://<GitHub 아이디>.github.io`를 등록합니다. 넣지 않으면 OpenStreetMap 지도로 배포됩니다.
3. **Actions** 탭에서 워크플로가 성공했는지 확인합니다. 변수만 바꿨다면 워크플로를 직접 다시 실행합니다.

비밀 키는 이곳에 넣지 않습니다. 저장소 변수는 빌드 결과에 그대로 나옵니다.
