// 거래대금 합계 (한국거래소 + 넥스트레이드 NXT) — '비교' 화면에서만 사용
// 기존 api/stock.js 는 그대로 두고, 통합(UN) 거래대금만 따로 받아옴
// 사용법: /api/total?codes=053800,0091L0&token=...  (token 은 /api/stock?action=token 에서 받은 값)
export default async function handler(req, res) {
  const APPKEY = process.env.KIS_APPKEY;
  const APPSECRET = process.env.KIS_APPSECRET;
  const BASE = (process.env.KIS_SERVER || 'real') === 'mock'
    ? 'https://openapivts.koreainvestment.com:29443'
    : 'https://openapi.koreainvestment.com:9443';
  const codes = String(req.query.codes || '').split(',').map(c => c.trim()).filter(c => /^[0-9A-Z]{6}$/.test(c)).slice(0, 30);
  const token = String(req.query.token || '');
  if (!APPKEY || !APPSECRET || !token || !codes.length) return res.status(200).json({ success: false, values: {} });

  try {
    const p = new URLSearchParams();
    codes.forEach((c, i) => {
      p.set('FID_COND_MRKT_DIV_CODE_' + (i + 1), 'UN'); // UN = 통합
      p.set('FID_INPUT_ISCD_' + (i + 1), c);
    });
    const r = await fetch(BASE + '/uapi/domestic-stock/v1/quotations/intstock-multprice?' + p, {
      headers: {
        authorization: 'Bearer ' + token,
        appkey: APPKEY,
        appsecret: APPSECRET,
        tr_id: 'FHKST11300006',
        custtype: 'P',
        'Content-Type': 'application/json; charset=utf-8',
      },
    });
    const d = await r.json();
    const values = {};
    (Array.isArray(d.output) ? d.output : []).forEach(o => {
      const v = parseInt(o.acml_tr_pbmn) || 0;
      if (o.inter_shrn_iscd && v) values[o.inter_shrn_iscd] = v;
    });
    const ok = Object.keys(values).length > 0;
    return res.status(200).json({ success: ok, values, reason: ok ? '' : (d.msg1 || '통합 거래대금 없음') });
  } catch (e) {
    return res.status(200).json({ success: false, values: {}, reason: e.message });
  }
}
