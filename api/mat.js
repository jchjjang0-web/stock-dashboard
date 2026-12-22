// 오늘 재료 기록: 화면에서 장이 끝난 뒤 묶은 '주요 재료'를 material.json 에 더해 GitHub 에 저장
// PC·휴대폰 어디서 열어도 같은 기록을 쓰게 하려는 것. 기존 api/save-data.js 와 같은 GITHUB_TOKEN 을 씀
// 보내는 값(POST): { day: '2026-12-22', groups: { '바이오': ['코드', ...], ... } }
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'POST 요청만 가능합니다' });
  const TOKEN = process.env.GITHUB_TOKEN;
  const OWNER = process.env.GITHUB_OWNER || 'jchjjang0-web';
  const REPO = process.env.GITHUB_REPO || 'stock-dashboard';
  if (!TOKEN) return res.status(200).json({ success: false, error: 'GITHUB_TOKEN 이 없습니다' });

  // 받은 값 검사: 날짜, 재료 이름(20자 이내), 종목코드만 받음
  const { day, groups } = req.body || {};
  if (!/^20\d\d-\d\d-\d\d$/.test(String(day)) || !groups || typeof groups !== 'object') return res.status(200).json({ success: false, error: '값이 맞지 않습니다' });
  const G = Object.entries(groups).slice(0, 15).map(([l, c]) => [String(l).replace(/[\/<>"]/g, ' ').trim().slice(0, 20), [...new Set([].concat(c).map(String).filter(x => /^[0-9A-Z]{6}$/.test(x)))].slice(0, 60)])
    .filter(([l, c]) => l && c.length);
  // 전체 묶음 기록(작은 재료·혼자 오른 종목 포함). 재료 판단에는 안 쓰고, 맞게 묶였는지 비교할 때만 씀
  const L = req.body.log && typeof req.body.log === 'object' ? req.body.log : null;
  const code = x => /^[0-9A-Z]{6}$/.test(String(x));
  const log = L ? { g: [].concat(L.g || []).slice(0, 30).map(g => [String(g[0]).slice(0, 20), String(g[1] || '').slice(0, 20), g[2] ? 1 : 0, [].concat(g[3] || []).filter(code).slice(0, 80)]), s: [].concat(L.s || []).filter(code).slice(0, 80) } : null;
  if (!G.length && !log) return res.status(200).json({ success: false, error: '저장할 재료가 없습니다' });

  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/material.json`;
  const head = { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json' };
  try {
    for (let i = 0; i < 3; i++) {
      const g = await fetch(url + '?ref=main', { headers: head });
      if (!g.ok) throw new Error('material.json 을 읽지 못했습니다 (' + g.status + ')');
      const f = await g.json();
      const m = JSON.parse(Buffer.from(f.content, 'base64').toString('utf-8'));
      m.m = m.m || {}; m.days = m.days || [];
      // 그날 것은 새로 보낸 것으로 바꿈
      const before = JSON.stringify(m);
      for (const k of Object.keys(m.m)) { m.m[k] = m.m[k].filter(([d, , s]) => !(d === day && s === 'a')); if (!m.m[k].length) delete m.m[k]; }
      for (const [l, c] of G) for (const k of c) (m.m[k] = m.m[k] || []).push([day, l, 'a']);
      if (G.length && !m.days.includes(day)) m.days.push(day);
      if (log) { m.log = m.log || {}; m.log[day] = log; const k = Object.keys(m.log).sort(); while (k.length > 30) delete m.log[k.shift()]; }
      m.days.sort(); m.upd = m.days[m.days.length - 1];
      if (JSON.stringify(m) === before) return res.status(200).json({ success: true, same: true });
      const p = await fetch(url, {
        method: 'PUT', headers: { ...head, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '오늘 재료 기록 (' + day + ')', sha: f.sha, branch: 'main', content: Buffer.from(JSON.stringify(m), 'utf-8').toString('base64') }),
      });
      if (p.ok) return res.status(200).json({ success: true });
      if (p.status !== 409 && p.status !== 422) throw new Error('GitHub 저장 실패 (' + p.status + ')');
      await new Promise(r => setTimeout(r, 800));   // 다른 기기가 같은 때 저장했으면 다시 읽고 시도
    }
    throw new Error('GitHub 저장이 계속 겹칩니다');
  } catch (e) {
    return res.status(200).json({ success: false, error: e.message });
  }
}
