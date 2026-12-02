# 틈 경로 프록시 (Cloudflare Worker)

ODsay 키를 브라우저·저장소·Actions 기록에 노출하지 않기 위한 중간 서버입니다. 코드는 `worker.js` 한 파일입니다.

```
틈 웹페이지 → Worker (키 보관, 출처 확인, 10분 재사용) → ODsay searchPubTransPathT
```

- `GET /route?sx=경도&sy=위도&ex=경도&ey=위도` — ODsay 경로 결과(JSON)를 그대로 돌려줍니다. 응답에 키가 섞이면 `***`로 가립니다.
- `GET /health` — `{ ok, hasKey }`. 키 값은 보여 주지 않습니다.
- `ALLOWED_ORIGINS`(기본: 배포 사이트와 localhost)에서 온 브라우저 요청만 받습니다.
- 같은 좌표(약 10m 단위) 검색은 10분간 한 번만 ODsay를 부릅니다. 무료 한도(하루 30건)를 아끼기 위한 것입니다.

## 배포 (Cloudflare 대시보드)

1. Cloudflare 대시보드 → **Workers & Pages** → **Create** → **Create Worker**(Hello World) → 이름 `teum-proxy` → **Deploy**.
2. **Edit code**를 눌러 기본 코드를 지우고 `worker.js` 내용을 전부 붙여 넣은 뒤 **Deploy**.
3. Worker의 **Settings → Variables and Secrets → Add** → 종류 **Secret**, 이름 `ODSAY_API_KEY`, 값에 ODsay 키 → **Deploy**.
4. 브라우저에서 `https://teum-proxy.<계정>.workers.dev/health`를 열어 `"hasKey":true`인지 확인합니다.
5. GitHub 저장소 Settings → Secrets and variables → Actions → **Variables**에 `TRANSIT_PROXY_URL` = `https://teum-proxy.<계정>.workers.dev` (끝 `/` 없이). 이 주소는 비밀이 아닙니다.

ODsay 키 자체는 GitHub Variables에 넣지 않습니다. 공개 저장소의 Actions 기록에 그대로 찍힙니다.

## 확인할 점

- ODsay 키는 URI 플랫폼(`mo0n1115.github.io`)용입니다. Worker는 고정 IP가 없어 Server 플랫폼 키를 쓸 수 없으므로, 요청에 `Referer: https://mo0n1115.github.io/`를 붙여 보냅니다. ODsay가 이를 거부하면 배포 사이트에 "경로 서버 오류"와 함께 예시 경로가 표시됩니다.
- 출처 확인은 브라우저 밖에서 위조할 수 있습니다. 하루 한도가 금방 소진되면 Cloudflare의 Rate limiting 규칙을 추가하세요.
- 결과 재사용(캐시)은 Worker 인스턴스 메모리에만 잠시 남습니다. ODsay 이용 조건의 저장 제한을 확인하고 필요하면 `CACHE_MS`를 줄이세요.

## 테스트

```bash
node --test proxy/worker.test.mjs
```
