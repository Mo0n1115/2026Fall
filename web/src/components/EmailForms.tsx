import { useState, type FormEvent, type ReactNode } from 'react';

const ERRORS: Record<string, string> = {
  'bad-email': '이메일 주소를 확인해 주세요',
  'bad-password': '비밀번호는 8자 이상이에요',
  'bad-link': '만료됐거나 이미 쓴 링크예요 · 다시 요청해 주세요',
  'email-taken': '다른 계정에 등록된 이메일이에요',
  'wrong-login': '비밀번호가 맞지 않아요',
  'mail-failed': '메일을 보내지 못했어요 · 1분 뒤 다시 시도해 주세요 (하루 5통까지)',
  'login-required': '다시 로그인해 주세요',
};

async function post(url: string, body: object): Promise<string | null> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (res?.ok) return null;
  const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
  return ERRORS[code ?? ''] ?? '처리하지 못했어요 · 잠시 뒤 다시 시도해 주세요';
}

/** A small form with one button: busy while sending, then an error or `done`. */
function Sender({ label, ready, send, done, children }: { label: string; ready: boolean; send(): Promise<string | null>; done: string; children?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const failed = await send();
    setBusy(false);
    setError(failed);
    setSent(!failed);
  };
  if (sent) return <p className="note" role="status">{done}</p>;
  return (
    <form className="password-form" onSubmit={submit}>
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="primary wide" disabled={busy || !ready}>
        {busy ? '처리 중…' : label}
      </button>
    </form>
  );
}

export function ForgotForm({ apiBase }: { apiBase: string }) {
  const [email, setEmail] = useState('');
  return (
    <Sender label="재설정 링크 받기" ready={!!email} send={() => post(`${apiBase}/auth/forgot`, { email })} done="등록된 이메일이면 재설정 링크를 보냈어요. 30분 안에 열어 주세요. 스팸함도 확인하고, 안 오면 1분 뒤 다시 요청해 주세요.">
      <p className="fine">확인을 마친 이메일로 아이디와 재설정 링크를 보내드려요.</p>
      <input aria-label="이메일" placeholder="이메일" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
    </Sender>
  );
}

export interface MailedLink {
  purpose: 'reset' | 'verify';
  token: string;
}

/** What a mailed link opens. Nothing is used up until the button is pressed (mail scanners open links). */
export function LinkAction({ apiBase, link, onDone, onClose }: { apiBase: string; link: MailedLink; onDone(): void; onClose(): void }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const reset = link.purpose === 'reset';
  const send = async () => {
    if (reset && password !== again) return '비밀번호가 서로 달라요';
    const failed = await post(`${apiBase}/auth/${link.purpose}`, { token: link.token, password });
    if (!failed) onDone();
    return failed;
  };
  return (
    <div className="mailed">
      <h2>{reset ? '새 비밀번호 정하기' : '이메일 확인'}</h2>
      <Sender
        label={reset ? '비밀번호 바꾸기' : '이 이메일 확인'}
        ready={!reset || (!!password && !!again)}
        send={send}
        done={reset ? '비밀번호를 바꿨어요. 모든 기기에서 로그아웃됐으니 새 비밀번호로 로그인해 주세요.' : '이메일을 확인했어요. 이제 비밀번호를 잊어도 재설정할 수 있어요.'}
      >
        {reset && <input aria-label="새 비밀번호" placeholder="새 비밀번호 (8자 이상)" type="password" autoComplete="new-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />}
        {reset && <input aria-label="새 비밀번호 확인" placeholder="새 비밀번호 확인" type="password" autoComplete="new-password" maxLength={128} value={again} onChange={(e) => setAgain(e.target.value)} />}
      </Sender>
      <button type="button" className="link-small" onClick={onClose}>
        닫기
      </button>
    </div>
  );
}

/** The address of one user name, and adding or changing it with the password. */
export function EmailSetting({ apiBase, username, email, pending }: { apiBase: string; username: string; email: string | null; pending?: string | null }) {
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState(pending ?? '');
  const [password, setPassword] = useState('');
  return (
    <div className="methods">
      <ul className="group">
        <li>
          <span>
            {username}
            <small>{email ?? (pending ? '이메일 확인 전' : '없음 · 비밀번호를 잊으면 찾을 수 없어요')}</small>
          </span>
          <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? '접기' : pending ? '다시 보내기' : email ? '바꾸기' : '등록'}
          </button>
        </li>
      </ul>
      {pending && <p className="note">{pending} 주소의 확인을 기다리고 있어요. 메일의 링크를 열고 ‘이 이메일 확인’을 눌러야 등록돼요. 링크는 30분 동안만 쓸 수 있어요.</p>}
      {open && (
        <Sender label="확인 메일 보내기" ready={!!next && !!password} send={() => post(`${apiBase}/auth/email`, { username, email: next, password })} done="확인 메일을 보냈어요. 30분 안에 링크를 열고 확인 버튼을 눌러 주세요.">
          <input aria-label="새 이메일" placeholder="이메일" type="email" autoComplete="email" value={next} onChange={(e) => setNext(e.target.value)} />
          <input aria-label="현재 비밀번호" placeholder="현재 비밀번호" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Sender>
      )}
    </div>
  );
}
