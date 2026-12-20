// 하루 동안 시간대별 가격 (한국투자증권 분봉). 아침 8시부터 저녁 8시까지, NXT 거래 포함
// 매일 기록을 쌓는 프로그램(make_watch.py)만 사용
// 사용법: /api/day?code=053800&date=20261218&from=0800&token=...
// 돌려주는 값: s = [[시간대, 고가, 저가, 마지막 가격], ...], ht·lt = 정규장(9:00~15:30) 고가·저가가 나온 시각
const num = v => parseFloat(v) || 0;
const pad = n => String(n).padStart(2, '0');
// 9시대는 10분, 그 뒤는 30분, 저녁은 1시간 단위로 묶음
function slot(t) {
  const h = +t.slice(0, 2), m = +t.slice(2);
  if (h < 9) return '0800';
  if (h === 9) return '09' + pad(Math.floor(m / 10) * 10);
  if (+t <= 1530) return t === '1530' ? '1500' : pad(h) + (m < 30 ? '00' : '30');
  return h === 15 ? '1540' : pad(Math.min(h, 19)) + '00';
}
const before = t => { const x = +t.slice(0, 2) * 60 + +t.slice(2, 4) - 1; return pad(Math.floor(x / 60)) + pad(x % 60) + '00'; };

export default async function handler(req, res) {
  const APPKEY = process.env.KIS_APPKEY;
  const APPSECRET = process.env.KIS_APPSECRET;
  const BASE = (process.env.KIS_SERVER || 'real') === 'mock'
    ? 'https://openapivts.koreainvestment.com:29443'
    : 'https://openapi.koreainvestment.com:9443';
  const code = String(req.query.code || '');
  const date = String(req.query.date || '');
  const from = String(req.query.from || '0800');
  const token = String(req.query.token || '');
  if (!APPKEY || !APPSECRET || !token || !/^[0-9A-Z]{6}$/.test(code) || !/^\d{8}$/.test(date) || !/^\d{4}$/.test(from)) return res.status(200).json({ success: false });

  const page = async (mk, hour) => {
    for (let i = 0; ; i++) {
      const q = new URLSearchParams({ FID_COND_MRKT_DIV_CODE: mk, FID_INPUT_ISCD: code, FID_INPUT_HOUR_1: hour, FID_INPUT_DATE_1: date, FID_PW_DATA_INCU_YN: 'Y', FID_FAKE_TICK_INCU_YN: '' });
      const r = await fetch(BASE + '/uapi/domestic-stock/v1/quotations/inquire-time-dailychartprice?' + q, {
        headers: { authorization: 'Bearer ' + token, appkey: APPKEY, appsecret: APPSECRET, tr_id: 'FHKST03010230', custtype: 'P', 'Content-Type': 'application/json; charset=utf-8' },
      });
      const d = await r.json();
      if (d.rt_cd === '0') return Array.isArray(d.output2) ? d.output2 : [];
      if (i >= 2) throw new Error(d.msg1 || '조회 실패');
      await new Promise(f => setTimeout(f, 500));   // 너무 자주 불렀을 때 잠깐 쉼
    }
  };
  // 한 번에 120분씩 저녁부터 거꾸로 받아옴
  const load = async (mk, start) => {
    const m = new Map();
    for (let hour = start, i = 0; i < 9; i++) {
      const all = await page(mk, hour), own = all.filter(r => r.stck_bsop_date === date && num(r.stck_prpr) > 0);
      own.forEach(r => m.set(r.stck_cntg_hour.slice(0, 4), r));
      if (!own.length || own.length < all.length) break;
      const first = own.map(r => r.stck_cntg_hour).sort()[0];
      if (first.slice(0, 4) <= from || first >= hour) break;
      hour = before(first);
    }
    return m;
  };
  try {
    let m = await load('UN', '200000');             // 한국거래소 + NXT
    if (!m.size) m = await load('J', '153000');     // 없으면 한국거래소만
    const rows = [...m].filter(([t]) => t >= from).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (!rows.length) return res.status(200).json({ success: false, reason: '자료 없음' });
    const s = [];
    let hi = 0, lo = Infinity, ht = '', lt = '';
    for (const [t, r] of rows) {
      const h = num(r.stck_hgpr) || num(r.stck_prpr), l = num(r.stck_lwpr) || num(r.stck_prpr), c = num(r.stck_prpr), k = slot(t), z = s[s.length - 1];
      if (z && z[0] === k) { z[1] = Math.max(z[1], h); z[2] = Math.min(z[2], l); z[3] = c; } else s.push([k, h, l, c]);
      if (t >= '0900' && t <= '1530') {
        if (h > hi) { hi = h; ht = t; }
        if (l < lo) { lo = l; lt = t; }
      }
    }
    return res.status(200).json({ success: true, s, ht, lt });
  } catch (e) {
    return res.status(200).json({ success: false, reason: e.message });
  }
}
