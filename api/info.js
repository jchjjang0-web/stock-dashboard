// 종목 하나의 시가총액·PER (한국투자증권)
// 종목을 눌렀을 때만 부름. 기존 api/stock.js 는 그대로 둠
// 사용법: /api/info?code=046120&token=...  (token 은 /api/stock?action=token 에서 받은 값)
export default async function handler(req, res) {
  const APPKEY = process.env.KIS_APPKEY;
  const APPSECRET = process.env.KIS_APPSECRET;
  const BASE = (process.env.KIS_SERVER || 'real') === 'mock'
    ? 'https://openapivts.koreainvestment.com:29443'
    : 'https://openapi.koreainvestment.com:9443';
  const code = String(req.query.code || '');
  const token = String(req.query.token || '');
  if (!APPKEY || !APPSECRET || !token || !/^[0-9A-Z]{6}$/.test(code)) return res.status(200).json({ success: false });

  try {
    const q = new URLSearchParams({ FID_COND_MRKT_DIV_CODE: 'J', FID_INPUT_ISCD: code });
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
    const o = d.output;
    const cap = parseInt(o && o.hts_avls) || 0;      // 시가총액 (억원)
    if (!cap) return res.status(200).json({ success: false, reason: d.msg1 || '값 없음' });
    const per = parseFloat(o.per) || 0;
    const eps = parseFloat(o.eps) || 0;              // 주당순이익. 0보다 작으면 적자
    return res.status(200).json({ success: true, cap, per: per > 0 && eps >= 0 ? per : 0, loss: eps < 0 || per < 0 });
  } catch (e) {
    return res.status(200).json({ success: false, reason: e.message });
  }
}
