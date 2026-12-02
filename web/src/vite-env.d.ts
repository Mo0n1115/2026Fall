/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_KAKAO_MAP_KEY?: string;
  /** Base URL of the 틈 Cloudflare Worker (proxy/worker.js). Public; holds no secret. */
  readonly VITE_TRANSIT_PROXY_URL?: string;
}
