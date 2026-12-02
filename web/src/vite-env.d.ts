/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_KAKAO_MAP_KEY?: string;
  /** Base path of the server API (default '/api'); '' disables real routes. Holds no secret. */
  readonly VITE_TRANSIT_API?: string;
}
