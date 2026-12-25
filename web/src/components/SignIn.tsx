import { useState, type FormEvent } from 'react';
import { EmailSetting, ForgotForm } from './EmailForms';

export type Provider = 'kakao' | 'google' | 'local';
export interface Me {
  configured: boolean;
  methods: { kakao: boolean; google: boolean; password: boolean; email?: boolean };
  user: { name: string; providers: Provider[]; local?: { username: string; email: string | null; pending?: string | null }[] } | null;
  /** Signed in at Kakao or Google, but without a user name here yet. */
  joining?: { provider: 'kakao' | 'google'; name: string };
}

const ERRORS: Record<string, string> = {
  'bad-username': '아이디는 영문 소문자, 숫자, 밑줄(_)로 4~20자를 입력해 주세요',
  'bad-password': '비밀번호는 8자 이상 입력해 주세요',
  taken: '이미 있는 아이디입니다. 다른 아이디를 입력해 주세요.',
  'signup-limit': '지금은 가입이 몰려 새 아이디를 만들 수 없습니다. 나중에 다시 시도해 주세요.',
  'bad-email': '이메일 주소를 확인해 주세요',
  'wrong-login': '아이디 또는 비밀번호가 맞지 않습니다. 5번 틀리면 15분 뒤에 다시 시도할 수 있습니다.',
  'login-required': '다시 로그인해 주세요',
  'join-expired': '연결하지 못했습니다. 취소한 뒤 카카오나 Google 로그인을 다시 눌러 주세요.',
};
export const NAMES: Record<Provider, string> = { kakao: '카카오', google: 'Google', local: '아이디' };
const MERGE = '연결할 계정에 저장한 경로는 지금 계정으로 옮겨집니다. 연결은 되돌릴 수 없습니다.';

/**
 * User name and password: sign in or sign up. `link` adds it to the signed-in account; `join` connects
 * the Kakao or Google user who is waiting for one.
 */
function PasswordForm({ apiBase, mode, mail, onDone }: { apiBase: string; mode: 'plain' | 'link' | 'join'; mail: boolean; onDone(notice?: string): void }) {
  const link = mode === 'link';
  const join = mode === 'join';
  const [email, setEmail] = useState('');
  const [signup, setSignup] = useState(join);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (signup && password !== again) return setError('비밀번호가 서로 다릅니다. 다시 입력해 주세요.');
    setBusy(true);
    setError(null);
    const res = await fetch(`${apiBase}/auth/${signup ? 'signup' : 'password'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, link, join, ...(signup && mail && email ? { email } : {}) }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      const { mail: sent } = (await res.json().catch(() => ({}))) as { mail?: string };
      return onDone(sent === 'sent' ? '확인 메일을 보냈습니다. 30분 안에 메일의 버튼을 눌러 주세요.' : sent === 'failed' ? '가입은 됐지만 확인 메일을 보내지 못했습니다. 로그인 탭에서 이메일을 다시 등록해 주세요.' : undefined);
    }
    const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
    setError(ERRORS[code ?? ''] ?? '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  };

  const make = link ? '새 아이디 만들기' : join ? '아이디 만들기' : '회원가입';
  const use = link ? '기존 아이디 연결' : join ? '기존 아이디' : '로그인';
  const go = signup ? make : join ? '로그인하고 연결' : use;
  return (
    <form className="password-form" onSubmit={submit}>
      <div className="segmented" role="group" aria-label="아이디 방식">
        {(join ? [true, false] : [false, true]).map((v) => (
          <button type="button" key={String(v)} aria-pressed={signup === v} className={signup === v ? "on" : ""} onClick={() => (setSignup(v), setError(null))}>
            {v ? make : use}
          </button>
        ))}
      </div>
      <input aria-label="아이디" placeholder="아이디" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={20} value={username} onChange={(e) => setUsername(e.target.value)} />
      <input aria-label="비밀번호" placeholder="비밀번호 (8자 이상)" type="password" autoComplete={signup ? 'new-password' : 'current-password'} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
      {signup && <input aria-label="비밀번호 확인" placeholder="비밀번호 확인" type="password" autoComplete="new-password" maxLength={128} value={again} onChange={(e) => setAgain(e.target.value)} />}
      {signup && mail && <input aria-label="이메일 (선택)" placeholder="이메일 (선택 · 비밀번호 찾기용)" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
      {signup && <p className="fine">{mail ? '이메일을 확인해 두면 비밀번호를 잊어도 재설정할 수 있습니다. 넣지 않아도 가입할 수 있습니다.' : '비밀번호를 잊으면 찾을 수 없습니다. 카카오나 Google을 연결해 두면 그 계정으로 로그인할 수 있습니다.'}</p>}
      {link && !signup && <p className="fine">{MERGE}</p>}
      {join && !signup && <p className="fine">로그인하면 바로 연결됩니다. 연결은 되돌릴 수 없습니다.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="primary wide" disabled={busy || !username || !password}>
        {busy ? '확인 중…' : go}
      </button>
    </form>
  );
}

function OAuthButtons({ apiBase, me }: { apiBase: string; me: Me }) {
  return (
    <>
      {me.methods.kakao && (
        <a className="kakao-login" href={`${apiBase}/auth/login`}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path fill="currentColor" d="M12 3C6.5 3 2 6.5 2 10.8c0 2.8 1.9 5.2 4.7 6.6L5.6 21l4.1-2.7c.7.1 1.5.2 2.3.2 5.5 0 10-3.5 10-7.7S17.5 3 12 3z" />
          </svg>
          카카오 로그인
        </a>
      )}
      {me.methods.google && (
        <a className="google-login" href={`${apiBase}/auth/google`}>
          <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.5 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5z" />
            <path fill="#4285F4" d="M47 24.5c0-1.6-.15-3.100-.4-4.5H24v9h12.900c-.6 3-2.3 5.5-4.8 7.2l7.6 5.900C44.1 38 47 31.9 47 24.5z" />
            <path fill="#FBBC05" d="M10.4 28.7c-.5-1.400-.8-2.900-.8-4.700s.3-3.300.8-4.700l-7.800-6.100C1 16.4 0 20.100 0 24s1 7.600 2.600 10.800l7.800-6.100z" />
            <path fill="#34A853" d="M24 48c6.2 0 11.500-2 15.300-5.500l-7.600-5.900c-2.1 1.400-4.800 2.300-7.700 2.300-6.300 0-11.700-4.100-13.600-9.900l-7.800 6.100C6.500 42.600 14.600 48 24 48z" />
          </svg>
          Google 로그인
        </a>
      )}
    </>
  );
}

/** Signed out: the user name first, then what may be connected to one. */
export function SignIn({ apiBase, me, onDone, onCancel }: { apiBase: string; me: Me; onDone(notice?: string): void; onCancel(): void }) {
  const [forgot, setForgot] = useState(false);
  if (me.joining && !forgot) {
    const who = NAMES[me.joining.provider];
    const done = (n?: string) => onDone([`${who} 계정을 연결했습니다. 다음부터 ${who}로도 로그인할 수 있습니다.`, n].filter(Boolean).join(' '));
    return (
      <>
        <h2>아이디 만들기</h2>
        {/* The name, because on a shared device it may be someone else who stopped halfway. */}
        <p className="muted">
          {who} 계정 <strong>{me.joining.name}</strong>에 아직 아이디가 없습니다. 아이디를 만들면 자동으로 연결됩니다.
        </p>
        <PasswordForm key="join" apiBase={apiBase} mode="join" mail={!!me.methods.email} onDone={done} />
        <div className="join-links">
          {me.methods.email && (
            <button type="button" className="link-small" onClick={() => setForgot(true)}>
              비밀번호 찾기
            </button>
          )}
          <button type="button" className="link-small" onClick={onCancel}>
            내 계정이 아닙니다 · 취소
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      {forgot ? <ForgotForm apiBase={apiBase} /> : <PasswordForm key="plain" apiBase={apiBase} mode="plain" mail={!!me.methods.email} onDone={onDone} />}
      {me.methods.email && (
        <button type="button" className="link-small" onClick={() => setForgot(!forgot)}>
          {forgot ? '로그인으로 돌아가기' : '비밀번호 찾기'}
        </button>
      )}
      {(me.methods.kakao || me.methods.google) && <p className="or">또는</p>}
      <OAuthButtons apiBase={apiBase} me={me} />
      {(me.methods.kakao || me.methods.google) && <p className="fine">처음이라면 아이디를 먼저 만듭니다. 만든 뒤에는 자동으로 연결됩니다.</p>}
      <p className="fine">
        로그인하면 자주 가는 경로를 저장할 수 있습니다. 아이디와 비밀번호(복원할 수 없게 변환한 값), 연결한 카카오 회원번호와 Google 계정 번호,{me.methods.email && ' 이메일(선택, 메일 발송 서비스 Resend에 전달),'} 장소 검색어와 ID만 저장합니다. 위치 좌표와 경로 결과는 저장하지 않습니다.
      </p>
    </>
  );
}

/** Signed in: every way in, connected or not, one row each. */
export function Methods({ apiBase, me, onDone, onMailed }: { apiBase: string; me: Me; onDone(notice?: string): void; onMailed(): void }) {
  const [adding, setAdding] = useState(false);
  const has = me.user!.providers;
  const offered = { kakao: me.methods.kakao, google: me.methods.google, local: me.methods.password };
  const rows = (['local', 'kakao', 'google'] as const).filter((p) => has.includes(p) || offered[p]);
  const LINK = { kakao: 'login', google: 'google' } as const;
  return (
    <div className="methods">
      <h3>로그인 방법</h3>
      <ul className="group">
        {rows.map((p) => (
          <li key={p}>
            <span>{NAMES[p]}</span>
            {has.includes(p) ? (
              <span className="linked">연결됨</span>
            ) : p === 'local' ? (
              <button type="button" className="text-button" aria-expanded={adding} onClick={() => setAdding(!adding)}>
                {adding ? '접기' : '연결'}
              </button>
            ) : (
              <a className="text-button" href={`${apiBase}/auth/${LINK[p]}?link=1`} aria-label={`${NAMES[p]} 연결`}>
                연결
              </a>
            )}
          </li>
        ))}
      </ul>
      {has.length < rows.length && <p className="fine">연결하면 어느 쪽으로 로그인해도 같은 계정입니다. {MERGE}</p>}
      {adding && !has.includes('local') && <PasswordForm apiBase={apiBase} mode="link" mail={!!me.methods.email} onDone={onDone} />}
      {me.methods.email && !!me.user!.local?.length && (
        <>
          <h3>비밀번호 찾기용 이메일</h3>
          {me.user!.local.map((l) => (
            <EmailSetting key={l.username} apiBase={apiBase} {...l} onSent={onMailed} />
          ))}
        </>
      )}
    </div>
  );
}
