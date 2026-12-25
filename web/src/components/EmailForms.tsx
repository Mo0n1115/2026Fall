import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

const ERRORS: Record<string, string> = {
  'bad-email': '이메일 주소를 확인해 주세요',
  'bad-password': '비밀번호는 8자 이상 입력해 주세요',
  'bad-link': '만료됐거나 이미 쓴 링크입니다. 다시 요청해 주세요.',
  'email-taken': '다른 계정에 등록된 이메일입니다',
  'wrong-login': '비밀번호가 맞지 않습니다',
  'mail-failed': '메일을 보내지 못했습니다. 1분 뒤 다시 시도해 주세요. 하루에 5통까지 보낼 수 있습니다.',
  'login-required': '다시 로그인해 주세요',
};

async function post(url: string, body: object): Promise<string | null> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (res?.ok) return null;
  const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
  return ERRORS[code ?? ''] ?? '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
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
    <Sender label="재설정 링크 받기" ready={!!email} send={() => post(`${apiBase}/auth/forgot`, { email })} done="등록된 이메일이면 재설정 링크를 보냈습니다. 30분 안에 열어 주세요. 메일이 안 보이면 스팸함을 확인하거나 1분 뒤 다시 요청해 주세요.">
      <p className="fine">확인을 마친 이메일로 아이디와 재설정 링크를 보냅니다</p>
      <input aria-label="이메일" placeholder="이메일" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
    </Sender>
  );
}

/** What a mailed reset link opens. Nothing is used up until the button is pressed (mail scanners open links). */
export function ResetForm({ apiBase, token, onDone, onClose }: { apiBase: string; token: string; onDone(): void; onClose(): void }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const send = async () => {
    if (password !== again) return '비밀번호가 서로 다릅니다. 다시 입력해 주세요.';
    const failed = await post(`${apiBase}/auth/reset`, { token, password });
    if (!failed) onDone();
    return failed;
  };
  return (
    <div className="mailed">
      <h2>새 비밀번호 정하기</h2>
      <Sender label="비밀번호 바꾸기" ready={!!password && !!again} send={send} done="비밀번호를 바꿨습니다. 모든 기기에서 로그아웃됐습니다. 새 비밀번호로 로그인해 주세요.">
        <input aria-label="새 비밀번호" placeholder="새 비밀번호 (8자 이상)" type="password" autoComplete="new-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
        <input aria-label="새 비밀번호 확인" placeholder="새 비밀번호 확인" type="password" autoComplete="new-password" maxLength={128} value={again} onChange={(e) => setAgain(e.target.value)} />
      </Sender>
      <button type="button" className="link-small" onClick={onClose}>
        닫기
      </button>
    </div>
  );
}

/** The address of one user name, and adding or changing it with the password. */
export function EmailSetting({ apiBase, username, email, pending, onSent }: { apiBase: string; username: string; email: string | null; pending?: string | null; onSent(): void }) {
  const [open, setOpen] = useState(false);
  // The address mailed last: a change made here shows at once, without asking who is signed in again.
  const [waiting, setWaiting] = useState(pending ?? null);
  const [confirmed, setConfirmed] = useState(false);
  const before = useRef(email);
  useEffect(() => {
    setWaiting(pending ?? null);
    if (email === before.current) return;
    // Confirmed from the mail, maybe in another window.
    before.current = email;
    setConfirmed(!!email);
    setOpen(false);
  }, [pending, email]);
  const [next, setNext] = useState(pending ?? '');
  const [password, setPassword] = useState('');
  const send = async () => {
    const failed = await post(`${apiBase}/auth/email`, { username, email: next, password });
    if (!failed) {
      setWaiting(next.trim().toLowerCase());
      setConfirmed(false);
      onSent();
    }
    return failed;
  };
  return (
    <div className="methods">
      <ul className="group">
        <li>
          <span>
            {username}
            <small>{email ?? (waiting ? '이메일 확인 전' : '등록한 이메일이 없습니다. 비밀번호를 잊으면 찾을 수 없습니다.')}</small>
          </span>
          <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? '접기' : waiting ? '다시 보내기' : email ? '바꾸기' : '등록'}
          </button>
        </li>
      </ul>
      {waiting && <p className="note">{waiting} 주소의 확인을 기다리고 있습니다. 메일의 버튼을 누르면 이 화면에 바로 반영됩니다. 30분 안에 눌러 주세요.</p>}
      {confirmed && !waiting && <p className="note" role="status">이메일을 확인했습니다. 이제 비밀번호를 잊어도 재설정할 수 있습니다.</p>}
      {open && (
        <Sender label="확인 메일 보내기" ready={!!next && !!password} send={send} done="확인 메일을 보냈습니다">
          <input aria-label="새 이메일" placeholder="이메일" type="email" autoComplete="email" value={next} onChange={(e) => setNext(e.target.value)} />
          <input aria-label="현재 비밀번호" placeholder="현재 비밀번호" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Sender>
      )}
    </div>
  );
}
