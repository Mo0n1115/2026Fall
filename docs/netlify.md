# 배포 안내

틈은 [Netlify](https://www.netlify.com/)에서 웹 화면과 서버 함수를 함께 배포합니다. `main`에 올리면 자동으로 배포되고, 빌드 설정은 저장소 루트의 [`netlify.toml`](../netlify.toml)에 있습니다.

```text
브라우저 → https://teum.m0on1115.com        웹 화면 (web/dist)
        → https://teum.m0on1115.com/api/…  서버 함수 (web/netlify/functions) → 외부 API, 데이터베이스
```

외부 API의 비밀 키는 Netlify 환경변수에만 넣습니다. 브라우저, 저장소, 빌드 결과에는 나오지 않습니다. 서버 함수 목록은 [개발 안내](../web/README.md#4-서버-api)에 있습니다.

---

## 1. 데이터베이스 만들기

로그인, 경로 저장, 1~9호선 시간표, 공지, 알림에 [Supabase](https://supabase.com/)를 씁니다. 없어도 길찾기는 동작합니다.

1. Supabase에서 새 프로젝트를 만듭니다. 지역은 서울을 권장합니다.
2. 다른 주소로 배포한다면 먼저 [`web/supabase/schema.sql`](../web/supabase/schema.sql)에서 알림을 확인하는 주소(`/api/alerts/tick`)를 배포할 주소로 바꿉니다.
3. SQL Editor에서 `schema.sql`을 한 번 실행합니다.
4. 1~9호선 시간표는 [`web/scripts/build_timetable.py`](../web/scripts/build_timetable.py)로 변환해 `subway_times` 표에 올립니다.

## 2. Netlify에 연결하기

1. [Netlify](https://app.netlify.com)에 GitHub 계정으로 가입합니다.
2. **Add new project → Import an existing project → GitHub**에서 저장소를 고릅니다.
3. 배포 브랜치는 `main`으로 두고, 빌드 설정은 `netlify.toml`이 채우므로 바꾸지 않습니다.
4. 아래 환경변수를 넣고 배포합니다.

## 3. 환경변수

| 이름 | 값 | 없으면 |
|---|---|---|
| `VITE_KAKAO_MAP_KEY` | 카카오 JavaScript 키 (공개용) | OpenStreetMap 지도와 예시 장소 사용 |
| `ODSAY_API_KEY` | ODsay URI 키 | 경로를 찾을 수 없음 |
| `SEOUL_SUBWAY_API_KEY` | 서울 열린데이터광장의 실시간 지하철 인증키 | 지하철 실시간 정보 없음 |
| `DATA_GO_KR_API_KEY` | 공공데이터포털 일반 인증키 (Decoding) | 버스, 신호, 빠른하차 정보 없음 |
| `TDATA_API_KEY` | 서울 T-Data 인증키 | 보행 신호 없음 |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase 프로젝트 주소와 서버 키 | 로그인, 저장, 공지, 알림 없음 |
| `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET` | 카카오 로그인 | 카카오 로그인 없음 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google 로그인 | Google 로그인 없음 |
| `RESEND_API_KEY` | [Resend](https://resend.com/) 키 | 이메일 확인과 비밀번호 재설정 없음 |
| `MAIL_FROM` (선택) | 보내는 메일 주소 | 틈의 기본 주소 사용 |

- 비밀 키는 **Contains secret values**를 체크하고, 적용 범위(Scopes)에 **Functions**를 포함합니다.
- `VITE_KAKAO_MAP_KEY`는 공개용이므로 체크하지 않습니다. 체크하면 빌드가 실패합니다.
- 환경변수를 바꾸면 **Deploys → Trigger deploy**로 다시 배포해야 반영됩니다.

공공데이터포털에서는 아래 서비스의 활용신청이 필요합니다. 인증키는 모두 같습니다.

| 제공처 | 서비스 |
|---|---|
| 서울특별시 | 정류소정보조회, 버스위치정보조회 |
| 경기도 | 버스도착정보 조회 |
| 인천광역시 | 도착정보 조회 (API 오류로 현재 사용하지 않음) |
| 행정안전부 | (전국 통합데이터) 교통안전 신호등 실시간 정보 |
| 국토교통부 (TAGO) | 지하철정보 |
| 서울교통공사 | 빠른하차정보 |

## 4. 주소 등록하기

배포한 주소를 각 서비스에 등록합니다. 주소를 바꾸면 다시 등록해야 합니다.

| 서비스 | 등록할 곳 | 값 |
|---|---|---|
| 카카오맵 | 플랫폼 키 → JavaScript SDK 도메인 | `https://<주소>` |
| 카카오 로그인 | Redirect URI | `https://<주소>/api/auth/callback` |
| Google 로그인 | 승인된 리디렉션 URI | `https://<주소>/api/auth/google-callback` |
| ODsay | 앱 URI | `<주소>` (`https://` 없이) |
| Resend | 도메인 | 메일을 보낼 도메인 |

메일의 링크와 서울 버스 재조회는 [`web/server/mail.ts`](../web/server/mail.ts)의 `SITE` 주소를 씁니다. 다른 주소로 배포한다면 이 값도 바꿉니다.

## 5. 확인하기

- `https://<주소>/api/health`가 `{"ok":true,"hasKey":true}`를 돌려주면 ODsay 키가 들어간 것입니다.
- 틈에서 경로를 찾고, 실시간 도착 정보와 지도가 나오는지 확인합니다.

## 알아 둘 점

- 다른 브랜치의 미리보기 주소는 카카오와 ODsay에 등록되어 있지 않아 지도와 경로가 나오지 않을 수 있습니다.
- 경로, 보행 길, 노선 모양, 저장, 알림 API는 틈 화면에서 보낸 요청만 받고, 주소창에 직접 입력한 요청은 거부합니다. 헤더를 흉내 낸 호출까지 막지는 못합니다.
- Netlify 무료 요금제는 배포와 함수 호출에 크레딧을 씁니다. 사용량을 가끔 확인합니다.
- 서버 함수는 고정된 인터넷 주소가 없습니다. 일부 서버가 서울 버스 서버에 연결되지 않으면 `/api/seoul-bus`를 거쳐 한 번 더 조회합니다.

예시 데이터로만 동작하는 GitHub Pages 배포는 [별도 문서](github-pages.md)에 있습니다.
