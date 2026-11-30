// 내역 보기 화면의 찾기: 검색어, 기간(이 달·전체), 카테고리 칩. 목록 그리기는 render.js의 renderHistory, 찾는 규칙은 core.js의 searchItems
const histRedraw = () => { renderHistory(); $('h-list').scrollTop = 0; };
$('search-open').onclick = () => openHistory({ focus: true });   // 내역 탭의 돋보기: 같은 화면을 검색 칸에 커서를 두고 연다
$('h-q').addEventListener('input', () => { hist.q = $('h-q').value; histRedraw(); });
$('h-scope').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-all]');
  if (b) { hist.all = b.dataset.all === '1'; histRedraw(); }
});
$('h-chips').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-chip]');
  if (!b) return;
  if (b.dataset.chip === 'mood') hist.mood = null;   // 통계에서 연 소비 평가·결제수단 칩: 누르면 풀린다
  else if (b.dataset.chip === 'pay') hist.pay = null;
  else hist.cat = b.dataset.chip || null;
  histRedraw();
});
$('h-sum').addEventListener('click', (e) => {   // 이 달에 찾는 내역이 없을 때의 '전체 기간에서 찾기'
  if (e.target.closest('#h-all-go')) { hist.all = true; histRedraw(); }
});
