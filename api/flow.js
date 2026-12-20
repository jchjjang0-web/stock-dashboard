// 종가베팅 화면의 수급·조심 표시와 외국인 선물 (한국투자증권)
// 종목: /api/flow?code=053800&token=...
//   f·o = 최근 3거래일 외국인·기관 순매수(억원), p = 오늘 프로그램 순매수(억원), hi = 1년 최고가, w = 거래소 경고
//   d = 날짜별 [날짜, 외국인(억원), 기관(억원)] 최근 30일 (매일 기록을 쌓을 때 사용)
// 선물: /api/flow?fut=1&token=...   v = 오늘 외국인 선물 순매수(억원)
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

export default async function handler(req, res) {
  const APPKEY = process.env.KIS_APPKEY;
  const APPSECRET = process.env.KIS_APPSECRET;
  const BASE = (process.env.KIS_SERVER || 'real') === 'mock'
    ? 'https://openapivts.koreainvestment.com:29443'
    : 'https://openapi.koreainvestment.com:9443';
  const code = String(req.query.code || '');
  const token = String(req.query.token || '');
  const fut = req.query.fut === '1';
  if (!APPKEY || !APPSECRET || !token || (!fut && !/^[0-9A-Z]{6}$/.test(code))) return res.status(200).json({ success: false });

  const call = async (path, tr, params) => {
    const r = await fetch(BASE + '/uapi/domestic-stock/v1/quotations/' + path + '?' + new URLSearchParams(params), {
      headers: { authorization: 'Bearer ' + token, appkey: APPKEY, appsecret: APPSECRET, tr_id: tr, custtype: 'P', 'Content-Type': 'application/json; charset=utf-8' },
    });
    const d = await r.json();
    if (d.rt_cd !== undefined && d.rt_cd !== '0') throw new Error(d.msg1 || '조회 실패');
    return d.output;
  };
  try {
    if (fut) {
      const o = await call('inquire-investor-time-by-market', 'FHPTJ04030000', { FID_INPUT_ISCD: 'K2I', FID_INPUT_ISCD_2: 'F001' });
      const r = Array.isArray(o) ? o[0] : o, v = r && num(r.frgn_ntby_tr_pbmn);   // 단위: 백만원
      return res.status(200).json(v ? { success: true, v: Math.round(v / 100) } : { success: false });
    }
    const q = { FID_COND_MRKT_DIV_CODE: 'J', FID_INPUT_ISCD: code };
    const [a, b] = await Promise.all([
      call('inquire-price', 'FHKST01010100', q).catch(() => null),
      call('inquire-investor', 'FHKST01010900', q).catch(() => null),
    ]);
    if (!a || !num(a.stck_prpr)) return res.status(200).json({ success: false });
    // 장중에는 오늘 칸이 비어 있어 건너뜀. 금액 = 순매수 주식 수 × 그날 종가
    const d = (Array.isArray(b) ? b : []).map(r => {
      const c = num(r.stck_clpr), f = num(r.frgn_ntby_qty), o = num(r.orgn_ntby_qty);
      return c && f !== null && o !== null && (f || o) ? [r.stck_bsop_date, Math.round(f * c / 1e7) / 10, Math.round(o * c / 1e7) / 10] : null;
    }).filter(Boolean);
    const sum = k => d.length >= 3 ? Math.round(d.slice(0, 3).reduce((s, r) => s + r[k], 0) * 10) / 10 : null;
    const w = [];
    const warn = { '01': '투자주의', '02': '투자경고', '03': '투자위험' }[a.mrkt_warn_cls_code];
    if (warn) w.push(warn);
    if (a.short_over_yn === 'Y') w.push('단기과열');
    if (a.mang_issu_cls_code === 'Y') w.push('관리종목');
    const pq = num(a.pgtr_ntby_qty);
    return res.status(200).json({
      success: true, f: sum(1), o: sum(2),
      p: pq === null ? null : Math.round(pq * num(a.stck_prpr) / 1e8),
      hi: num(a.w52_hgpr) || 0, w, d,
    });
  } catch (e) {
    return res.status(200).json({ success: false, reason: e.message });
  }
}
