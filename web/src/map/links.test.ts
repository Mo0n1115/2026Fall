import { describe, expect, it } from 'vitest';
import { kakaoTransitLink } from './links';

describe('kakaoTransitLink', () => {
  it('builds a public-transit directions URL with encoded names', () => {
    const url = kakaoTransitLink(
      { id: 'a', name: '서울역', position: [37.5547, 126.9707] },
      { id: 'b', name: '잠실, 롯데', position: [37.5133, 127.1001] },
    );
    expect(url).toBe(
      `https://map.kakao.com/link/by/traffic/${encodeURIComponent('서울역')},37.5547,126.9707/${encodeURIComponent('잠실  롯데')},37.5133,127.1001`,
    );
  });
});
