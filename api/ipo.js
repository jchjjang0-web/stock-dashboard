// 신규상장 달력: 공모가·상장일 (한국투자증권 예탁원정보 공모주청약일정)과 첫날 상승률
// 기존 api 파일은 그대로 둠
// 사용법: /api/ipo?ym=202612&token=...  (token 은 /api/stock?action=token 에서 받은 값)
// 돌려주는 값: items = [{code, name, date:'2026-12-21', price: 공모가, first: 첫날 상승률(%) 또는 null}, ...]
const digits = v => String(v == null ? '' : v).replace(/\D/g, '');
const num = v => parseFloat(String(v == null ? '' : v).replace(/,/g, '')) || 0;
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, '');
const shift = (s, n) => ymd(new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8) + n)));
const nap = ms => new Promise(f => setTimeout(f, ms));

export default async function handler(req, res) {
  const APPKEY = process.env.KIS_APPKEY;
  const APPSECRET = process.env.KIS_APPSECRET;
  const BASE = (process.env.KIS_SERVER || 'real') === 'mock'
    ? 'https://openapivts.koreainvestment.com:29443'
    : 'https://openapi.koreainvestment.com:9443';
  const ym = String(req.query.ym || '');
  const token = String(req.query.token || '');
  if (!APPKEY || !APPSECRET || !token || !/^20\d{2}(0[1-9]|1[0-2])$/.test(ym)) return res.status(200).json({ success: false, reason: '요청 값이 맞지 않습니다' });

  const call = async (path, trId, params, cont) => {
    for (let i = 0; ; i++) {
      const r = await fetch(BASE + path + '?' + new URLSearchParams(params), {
        headers: { authorization: 'Bearer ' + token, appkey: APPKEY, appsecret: APPSECRET, tr_id: trId, tr_cont: cont || '', custtype: 'P', 'Content-Type': 'application/json; charset=utf-8' },
      });
      const d = await r.json();
      if (d.rt_cd === '0') return { d, more: r.headers.get('tr_cont') === 'M' };
      if (i >= 2) throw new Error(d.msg1 || '조회 실패');
      await nap(500);   // 너무 자주 불렀을 때 잠깐 쉼
    }
  };

  try {
    // 청약은 상장보다 먼저 하므로, 그 달보다 석 달쯤 앞부터 찾아서 상장일이 그 달인 것만 남김
    const from = shift(ym + '01', -90), to = shift(ym + '01', 45), today = ymd(new Date(Date.now() + 9 * 36e5));
    const rows = [];
    for (let i = 0, cont = ''; i < 8; i++) {
      const { d, more } = await call('/uapi/domestic-stock/v1/ksdinfo/pub-offer', 'HHKDB669108C0', { SHT_CD: '', CTS: '', F_DT: from, T_DT: to }, cont);
      rows.push(...[].concat(d.output1 || []));
      if (!more) break;
      cont = 'N'; await nap(120);
    }
    // 주간사마다 한 줄씩 올 수 있어 종목별로 하나로 합침
    const map = new Map();
    for (const r of rows) {
      const code = String(r.sht_cd || '').trim().slice(-6), date = digits(r.list_dt);
      if (!/^[0-9A-Z]{6}$/.test(code) || date.length !== 8 || !date.startsWith(ym)) continue;
      const name = String(r.isin_name || r.prdt_name || '').replace(/(보통주|\(주\)|주식회사)/g, '').trim();
      const o = map.get(code) || { code, name, date, price: 0 };
      o.name = o.name || name; o.price = o.price || num(r.fix_subscr_pri);
      map.set(code, o);
    }
    const list = [...map.values()], out = [];
    const one = async o => {
      if (!o.name) {
        try {
          const { d } = await call('/uapi/domestic-stock/v1/quotations/search-stock-info', 'CTPF1002R', { PRDT_TYPE_CD: '300', PDNO: o.code });
          o.name = String((d.output && d.output.prdt_abrv_name) || '').trim();
        } catch (e) {}
      }
      if (!o.name) o.name = o.code;
      if (/스팩|기업인수목적/.test(o.name)) return;
      // 상장일 전에 이미 거래되던 종목은 새로 상장하는 회사가 아니라 주식을 더 찍은 회사이므로 뺌
      let first = null;
      try {
        const end = o.date < today ? o.date : today;
        const { d } = await call('/uapi/domestic-stock/v1/quotations/inquire-daily-itemchartprice', 'FHKST03010100', {
          FID_COND_MRKT_DIV_CODE: 'J', FID_INPUT_ISCD: o.code, FID_INPUT_DATE_1: shift(end, -40), FID_INPUT_DATE_2: end, FID_PERIOD_DIV_CODE: 'D', FID_ORG_ADJ_PRC: '1',
        });
        const days = (Array.isArray(d.output2) ? d.output2 : []).filter(x => x && num(x.stck_clpr) && num(x.acml_vol));
        if (days.some(x => x.stck_bsop_date < o.date)) return;
        const f = days.find(x => x.stck_bsop_date === o.date);
        if (f && o.price) first = Math.round((num(f.stck_clpr) / o.price - 1) * 1e4) / 100;
      } catch (e) {}   // 아직 상장 전이면 값이 없음
      out.push({ code: o.code, name: o.name, date: o.date.slice(0, 4) + '-' + o.date.slice(4, 6) + '-' + o.date.slice(6), price: o.price, first });
    };
    for (let i = 0; i < list.length; i += 5) { await Promise.all(list.slice(i, i + 5).map(one)); if (i + 5 < list.length) await nap(350); }
    out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return res.status(200).json({ success: true, items: out });
  } catch (e) {
    return res.status(200).json({ success: false, reason: e.message });
  }
}
