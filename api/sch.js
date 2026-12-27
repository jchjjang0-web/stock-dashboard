// 일정 달력에 직접 넣은 일정: GitHub 의 mysch.json 에 저장해서 PC·휴대폰이 같이 씀
// GET  /api/sch                                   → { success, l:[일정] }
// POST /api/sch { add:{ a:'2027-01-06', b:'2027-01-09', n:'이름', k:'e'|'m', i:'관련 이슈' } }  또는 { del:'번호' }
// 기존 저장 기능과 같은 GITHUB_TOKEN 을 씀
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const no = error => res.status(200).json({ success: false, error });
  const TOKEN = process.env.GITHUB_TOKEN;
  const OWNER = process.env.GITHUB_OWNER || 'jchjjang0-web', REPO = process.env.GITHUB_REPO || 'stock-dashboard';
  if (!TOKEN) return no('GITHUB_TOKEN 이 없습니다');
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/mysch.json`;
  const head = { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json' };
  const read = async () => {
    const r = await fetch(url + '?ref=main', { headers: head, cache: 'no-store' });
    if (r.status === 404) return { l: [] };
    if (!r.ok) throw new Error('저장된 일정을 읽지 못했습니다 (' + r.status + ')');
    const f = await r.json(); return { sha: f.sha, l: JSON.parse(Buffer.from(f.content, 'base64').toString('utf-8')).l || [] };
  };
  const txt = (x, n) => String(x || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const isDay = s => /^20\d\d-\d\d-\d\d$/.test(String(s)) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  try {
    if (req.method !== 'POST') return res.status(200).json({ success: true, l: (await read()).l });
    const b = req.body || {}, x = b.add; let one = null;
    if (x) {
      one = { id: Date.now().toString(36), a: x.a, b: x.b || x.a, n: txt(x.n, 30), k: x.k === 'm' ? 'm' : 'e', i: txt(x.i, 40) };
      if (!one.n) return no('일정 이름을 적어주세요');
      if (!isDay(one.a) || !isDay(one.b)) return no('날짜를 골라주세요');
      if (one.b < one.a) return no('끝나는 날이 시작하는 날보다 빠릅니다');
      if (Date.parse(one.b) - Date.parse(one.a) > 31 * 864e5) return no('한 일정은 한 달까지만 넣을 수 있습니다');
    } else if (!/^[0-9a-z]{1,20}$/.test(String(b.del || ''))) return no('값이 맞지 않습니다');
    for (let i = 0; i < 4; i++) {
      const { sha, l } = await read();
      if (one && l.some(y => y.a === one.a && y.b === one.b && y.n === one.n)) return res.status(200).json({ success: true, l });
      if (one && l.length >= 200) return no('직접 넣은 일정이 200개를 넘었습니다. 지난 일정을 지워주세요');
      const next = (one ? [...l, one] : l.filter(y => y.id !== b.del)).sort((p, q) => (p.a < q.a ? -1 : p.a > q.a ? 1 : 0));
      const p = await fetch(url, {
        method: 'PUT', headers: { ...head, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: one ? '일정 추가' : '일정 삭제', branch: 'main', ...(sha ? { sha } : {}), content: Buffer.from(JSON.stringify({ l: next }), 'utf-8').toString('base64') }),
      });
      if (p.ok) return res.status(200).json({ success: true, l: next });
      if (p.status !== 409 && p.status !== 422) throw new Error('GitHub 저장 실패 (' + p.status + ')');
      await new Promise(r => setTimeout(r, 700));   // 다른 기기가 같은 때 저장했으면 다시 읽고 시도
    }
    throw new Error('GitHub 저장이 계속 겹칩니다');
  } catch (e) { return no(e.message); }
}
