import { expect, it } from 'vitest';
import { mailHtml, SITE } from './mail';

it('lays the mail out with the icon and the link as a button, with everything escaped', () => {
  const link = `${SITE}/#reset=abc`;
  const html = mailHtml(`아이디: <b>x</b>\n둘째 줄\n\n${link}\n\n끝`, link, '정하기');
  expect(html).toContain(`<img src="${SITE}/icon-192.png"`);
  expect(html).toContain(`<a href="${link}"`);
  expect(html).toContain('아이디: &#60;b&#62;x&#60;/b&#62;<br>둘째 줄');
  expect(html).not.toContain('<b>');
});
