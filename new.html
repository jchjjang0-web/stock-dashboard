// 네이버 뉴스 검색 (Vercel Serverless Function)
// 네이버 클라우드 NAVER API HUB에서 받은 키를 사용
// 필요한 Vercel 환경변수: NAVER_CLIENT_ID, NAVER_CLIENT_SECRET
// 사용법: /api/news?q=휴머노이드
const ENT = { '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ' };
const clean = s => String(s || '')
  .replace(/<\/?b>/g, '')
  .replace(/&(quot|amp|lt|gt|#39|apos|nbsp);/g, m => ENT[m]);

export default async function handler(req, res) {
  const id = process.env.NAVER_CLIENT_ID;
  const secret = process.env.NAVER_CLIENT_SECRET;
  // 키가 아직 없으면 에러 대신 "키 없음"으로 알려줌 → 화면은 네이버 바로가기로 대신함
  if (!id || !secret) return res.status(200).json({ success: false, reason: 'nokey', items: [] });

  const q = String(req.query.q || '').trim().slice(0, 60);
  if (!q) return res.status(400).json({ success: false, reason: '검색어(q)가 없습니다', items: [] });

  try {
    const qs = 'display=100&start=1&sort=date&query=' + encodeURIComponent(q);
    // 1) 새 방식: 네이버 클라우드의 NAVER API HUB
    let r = await fetch('https://naverapihub.apigw.ntruss.com/search/v1/news?format=json&' + qs, {
      headers: { 'X-NCP-APIGW-API-KEY-ID': id, 'X-NCP-APIGW-API-KEY': secret },
    });
    // 2) 예전 네이버 개발자센터 키를 넣은 경우 (2027년 6월 30일까지 사용 가능)
    if (r.status === 401 || r.status === 403) {
      r = await fetch('https://openapi.naver.com/v1/search/news.json?' + qs, {
        headers: { 'X-Naver-Client-Id': id, 'X-Naver-Client-Secret': secret },
      });
    }
    const d = await r.json();
    if (!Array.isArray(d.items)) {
      return res.status(200).json({ success: false, reason: d.errorMessage || '네이버 응답 오류', items: [] });
    }
    // 같은 검색어는 10분 동안 저장해둔 결과를 다시 씀 (하루 호출 한도 절약)
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=1200');
    return res.status(200).json({
      success: true,
      items: d.items.map(n => ({ title: clean(n.title), desc: clean(n.description), link: n.link || n.originallink, src: n.originallink || '', date: n.pubDate })),
    });
  } catch (e) {
    return res.status(200).json({ success: false, reason: e.message, items: [] });
  }
}
