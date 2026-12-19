// 거래대금 합계 (한국거래소 + 넥스트레이드 NXT) — '비교' 화면에서만 사용
// 기존 api/stock.js 는 그대로 두고, 통합(UN) 거래대금만 따로 받아옴
// 사용법: /api/total?codes=053800,0091L0&token=...  (token 은 /api/stock?action=token 에서 받은 값)
export default async function handler(req, res) {
  const APPKEY = process.env.KIS_APPKEY;
  const APPSECRET = process.env.KIS_APPSECRET;
  const BASE = (process.env.KIS_SERVER || 'real') === 'mock'
    ? 'https://openapivts.koreainvestment.com:29443'
    : 'https://openapi.koreainvestment.com:9443';
  const codes = String(req.query.codes || '').split(',').map(c => c.trim()).filter(c => /^[0-9A-Z]{6}$/.test(c)).slice(0, 20);
  const token = String(req.query.token || '');
  if (!APPKEY || !APPSECRET || !token || !codes.length) return res.status(200).json({ success: false, values: {} });

  try {
    // 종목을 하나씩 조회 (통합 시세는 이 방식에서 지원). 한 번에 5개씩, 사이에 잠깐 쉬어감
    const values = {};
    let msg = '';
    const one = async code => {
      const q = new URLSearchParams({ FID_COND_MRKT_DIV_CODE: 'UN', FID_INPUT_ISCD: code });
      const r = await fetch(BASE + '/uapi/domestic-stock/v1/quotations/inquire-price?' + q, {
        headers: {
          authorization: 'Bearer ' + token,
          appkey: APPKEY,
          appsecret: APPSECRET,
          tr_id: 'FHKST01010100',
          custtype: 'P',
          'Content-Type': 'application/json; charset=utf-8',
        },
      });
      const d = await r.json();
      const v = parseInt(d.output && d.output.acml_tr_pbmn) || 0;
      if (v) values[code] = v; else msg = d.msg1 || msg;
    };
    for (let i = 0; i < codes.length; i += 5) {
      await Promise.all(codes.slice(i, i + 5).map(c => one(c).catch(e => { msg = e.message; })));
      if (i + 5 < codes.length) await new Promise(r => setTimeout(r, 300));
    }
    const ok = Object.keys(values).length > 0;
    return res.status(200).json({ success: ok, values, reason: ok ? '' : (msg || '통합 거래대금 없음') });
  } catch (e) {
    return res.status(200).json({ success: false, values: {}, reason: e.message });
  }
}
