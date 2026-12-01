// 사용자 입장의 한 달 시나리오: 처음 켜기 → 입력·수정·삭제 → 예산·카드·고정지출 → 문자 붙여넣기 → 화면끼리 숫자 맞추기
// 실행: npm run test:browser (크롬이 필요해요. 다른 곳에 있으면 CHROME 환경 변수로 경로를 알려 주세요)
// 화면은 임시 폴더에 찍혀요. 데이터는 모두 가짜 값이에요
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

import os from 'node:os';
import { fileURLToPath } from 'node:url';
const root = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = process.argv[3] || path.join(os.tmpdir(), 'ledger-browser-test-month');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
fs.mkdirSync(out, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(d); } });
}).listen(0);
const port = srv.address().port;
const clock = `(()=>{const R=Date,base=new R(2026,10,25,14,30,0).getTime(),t0=R.now();
class D extends R{constructor(...a){a.length?super(...a):super(base+(R.now()-t0))}static now(){return base+(R.now()-t0)}}
window.Date=D;})();
// 내려받기(CSV·JSON)를 가로채서 내용을 남긴다
(()=>{const blobs=new Map();const oc=URL.createObjectURL.bind(URL);URL.createObjectURL=(b)=>{const u=oc(b);blobs.set(u,b);return u;};
window.__downloads=[];const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){const b=blobs.get(this.href);if(b&&this.download){b.text().then(t=>window.__downloads.push({name:this.download,text:t}));return;}return click.call(this);};})();`;

const prof = fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'e2e-'));
const ch = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9335', `--user-data-dir=${prof}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let list;
for (let i = 0; i < 50 && !list; i++) { try { list = await (await fetch('http://127.0.0.1:9335/json')).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const errors = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 200)); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval error'); return r.result?.result?.value; };
let shotN = 0;
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(out, `${String(++shotN).padStart(2, '0')}-${name}.png`), Buffer.from(r.result.data, 'base64')); };
const results = [];
const check = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` — 기대 ${JSON.stringify(want)}, 실제 ${JSON.stringify(got)}`}`); };
const text = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent||''`);
const num = (s) => Number(String(s).replace(/[^\d-]/g, '')) || 0;

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 860, deviceScaleFactor: 2, mobile: true });
await send('Page.addScriptToEvaluateOnNewDocument', { source: clock });
await send('Page.navigate', { url: `http://localhost:${port}/` });
await sleep(1500);

// 사용자처럼 + 버튼으로 내역을 넣는 도우미 (날짜만 숨은 값으로 정한다: 돌려서 고르는 창은 자동 조작이 어렵다)
await ev(`window.T = {
  async add(o) {
    document.getElementById('fab').click(); await new Promise(r=>setTimeout(r,250));
    if (o.type === 'in') { document.querySelector('input[name=type][value=in]').click(); await new Promise(r=>setTimeout(r,100)); }
    const a = document.getElementById('amount'); a.value = String(o.amount); a.dispatchEvent(new Event('input',{bubbles:true}));
    if (o.cat) { const b=[...document.querySelectorAll('#cat-chips button')].find(b=>b.textContent.trim()===o.cat); if(!b) throw new Error('카테고리 칩 없음 '+o.cat); b.click(); }
    if (o.forCat) { const b=[...document.querySelectorAll('#forcat-chips button')].find(b=>b.textContent.trim()===o.forCat); if(!b) throw new Error('정산 칩 없음'); b.click(); }
    if (o.memo) { const m=document.getElementById('memo'); m.value=o.memo; m.dispatchEvent(new Event('input',{bubbles:true})); }
    if (o.pay || o.mood || o.date) {
      if (document.getElementById('more-btn').getAttribute('aria-expanded')!=='true') document.getElementById('more-btn').click();
      if (o.pay) document.querySelector('input[name=pay][value='+o.pay+']').click();
      if (o.mood) document.querySelector('input[name=mood][value='+o.mood+']').click();
      if (o.date) { setDateValue(o.date); setTimeValue(o.time || ''); }
    }
    if (o.time && !o.date) setTimeValue(o.time);
    document.querySelector('#form button[type=submit]').click(); await new Promise(r=>setTimeout(r,300));
  }
};1`);

// ---- 1. 처음 켰을 때 ----
await shot('first-launch');
results.push(`INFO 첫 화면 문구: ${(await text('#empty')).trim()} | 요약: ${(await text('#summary')).replace(/\s+/g, ' ').trim().slice(0, 80)}`);
await ev(`document.getElementById('fab').click()`); await sleep(400);
await shot('record-empty');
results.push(`INFO 내역 추가 기본값: 결제수단 ${await ev(`(document.querySelector('input[name=pay]:checked')||{}).value||'없음'`)} · 카테고리 ${await ev(`document.getElementById('category').value`)} · 접힌 요약 '${await text('#more-sum')}'`);
await ev(`document.getElementById('cancel').click()`); await sleep(300);

// ---- 2. 한 달치 입력 ----
const E = [
  { amount: 12000, cat: '식비', memo: '점심', pay: 'card', mood: 'need', time: '12:30' },
  { amount: 4800, cat: '카페/간식', memo: '커피', pay: 'card', mood: 'want', time: '10:05' },
  { amount: 36000, cat: '식비', memo: '친구들 저녁(내가 계산)', pay: 'card', date: '2026-11-24', time: '19:00' },
  { type: 'in', amount: 24000, cat: '정산', forCat: '식비', memo: '친구들 저녁값', date: '2026-11-24' },
  { type: 'in', amount: 2500000, cat: '급여', memo: '월급', date: '2026-11-10' },
  { amount: 500000, cat: '고정비', memo: '월세', pay: 'transfer', mood: 'need', date: '2026-11-05', time: '09:00' },
  { amount: 1450, cat: '교통', memo: '버스', pay: 'card', date: '2026-11-03', time: '08:10' },
  { amount: 89000, cat: '쇼핑', memo: '충동구매', pay: 'card', mood: 'regret', date: '2026-11-15', time: '21:00' },
  { amount: 8000, cat: '식비', memo: '시장 분식', pay: 'cash', date: '2026-11-20', time: '13:00' },
  { amount: 20000, cat: '식비', memo: '지난달 외식', pay: 'card', date: '2026-10-28', time: '19:00' },
];
for (const e of E) await ev(`T.add(${JSON.stringify(e)})`);
await ev(`cur = new Date(2026, 10, 1); render()`); await sleep(400);
check('입력한 내역 수', await ev(`items.length`), 10);
await shot('home-after-input');

// ---- 3. 수정·삭제·되돌리기 ----
await ev(`(async()=>{openDialog(items.find(i=>i.memo==='커피'));await new Promise(r=>setTimeout(r,250));const a=document.getElementById('amount');a.value='5200';a.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#form button[type=submit]').click();})()`);
await sleep(400);
check('수정: 커피 금액', await ev(`items.find(i=>i.memo==='커피').amount`), 5200);
await ev(`(async()=>{openDialog(items.find(i=>i.memo==='버스'));await new Promise(r=>setTimeout(r,250));document.getElementById('del').click();})()`);
await sleep(400);
await shot('delete-toast');
await sleep(400);
const tg = await ev(`(()=>{const t=document.getElementById('toast').getBoundingClientRect(),s=document.getElementById('summary').getBoundingClientRect(),f=document.getElementById('fab').getBoundingClientRect(),n=document.querySelector('nav').getBoundingClientRect();return {overSummary: t.top < s.bottom && t.bottom > s.top, fabAbove: f.bottom <= t.top + 1, aboveNav: t.bottom <= n.top + 1}})()`);
check('토스트가 지출 합계를 가리지 않음', tg.overSummary, false);
check('토스트가 아래 탭 위에 뜸', tg.aboveNav, true);
check('토스트가 떠 있는 동안 + 버튼이 그 위로', tg.fabAbove, true);
check('삭제 직후 버스 없음', await ev(`!items.some(i=>i.memo==='버스')`), true);
await ev(`document.getElementById('toast-undo').click()`); await sleep(400);
check('되돌리기로 버스 살아남', await ev(`items.some(i=>i.memo==='버스')`), true);
await ev(`(async()=>{openDialog(items.find(i=>i.memo==='충동구매'));await new Promise(r=>setTimeout(r,250));document.getElementById('del').click();})()`);
await sleep(300);
check('충동구매 지움', await ev(`!items.some(i=>i.memo==='충동구매')`), true);

// ---- 4. 예산·카드·고정지출 ----
await ev(`document.querySelector('[data-tab="stats"]').click()`); await sleep(1500);
await ev(`(async()=>{openBudget();await new Promise(r=>setTimeout(r,250));const b=document.getElementById('bamount');b.value='400000';b.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#bform button[type=submit]').click();})()`);
await sleep(500);
check('예산 저장', await ev(`settings.budget`), 400000);
await ev(`settings.cardDay = 15; settings.cardStart = 1; saveSettings(); render()`);   // 결제일·시작일은 돌려서 고르는 창이라 값만 넣는다
await ev(`document.querySelector('[data-tab="list"]').click()`); await sleep(400);
await ev(`(async()=>{openFixedList();await new Promise(r=>setTimeout(r,300));document.getElementById('fixed-add').click();await new Promise(r=>setTimeout(r,300));
  document.getElementById('fname').value='테스트영상구독';const fa=document.getElementById('famount');fa.value='13500';fa.dispatchEvent(new Event('input',{bubbles:true}));
  document.querySelector('input[name=fkind][value=sub]').click();setFday(28);document.querySelector('#fform button[type=submit]').click();})()`);
await sleep(500);
await shot('fixed-list');
await ev(`document.getElementById('xdlg').open && document.getElementById('x-close').click()`); await sleep(300);
check('고정지출 저장(구독, 28일)', await ev(`settings.fixed.map(f=>[f.name,f.amount,f.day,f.category,!!f.sub])`), [['테스트영상구독', 13500, 28, '구독', true]]);

// ---- 5. 문자 붙여넣기: 새 결제 1건 + 이미 넣은 점심(중복) ----
await ev(`(async()=>{document.getElementById('fab').click();await new Promise(r=>setTimeout(r,250));document.getElementById('sms-open').click();await new Promise(r=>setTimeout(r,250));
  const t=document.getElementById('sms-text');t.value='[Web발신]\\n우리카드 승인\\n6,500원 일시불\\n11/25 13:10\\n테스트분식\\n\\n[Web발신]\\n우리카드 승인\\n12,000원 일시불\\n11/25 12:31\\n테스트식당';t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
await sleep(500);
const smsState = await ev(`[...document.querySelectorAll('#sms-result .sms-row')].map(r=>r.querySelector('.chip').textContent+':'+r.querySelector('input[type=checkbox]').checked)`);
await shot('sms-confirm');
check('붙여넣기: 새 결제는 새 내역, 점심은 이미 있어요', smsState.sort(), ['새 내역:true', '이미 있어요:false']);
check('이미 있어요 줄이 어느 내역과 같은지 보여 줌', await ev(`[...document.querySelectorAll('#sms-result .sms-row')].map(r=>r.querySelector('.sms-target')?.textContent||'').find(t=>t.includes('가계부의'))`), "가계부의 '점심' 11/25 12:30 12,000원과 같은 결제예요. 따로 넣으려면 체크하세요.");
check('이미 있어요 줄의 칸은 읽기만', await ev(`(()=>{const r=[...document.querySelectorAll('#sms-result .sms-row')].find(r=>r.querySelector('.chip').textContent==='이미 있어요');return [r.querySelector('.sms-edit input').readOnly, r.querySelector('.sms-edit select').disabled]})()`), [true, true]);
await ev(`document.getElementById('sms-add').click()`); await sleep(500);
check('붙여넣기 뒤 내역 수(10-1+1)', await ev(`items.length`), 10);

// ---- 6. 화면끼리 숫자 맞추기 ----
await ev(`cur = new Date(2026, 10, 1); tab='list'; render()`); await sleep(600);
await shot('home-final');
const want = { out: 12000 + 5200 + 36000 + 500000 + 1450 + 8000 + 6500, inc: 2500000 + 24000, settle: 24000 };
want.netOut = want.out - want.settle; want.bal = want.inc - want.out;
check('홈 지출(정산 뺀 실지출)', num(await text('#sum-out')), want.netOut);
check('홈 수입(정산 뺀 실수입)', num(await text('#sum-in')), want.inc - want.settle);
check('홈 합계(수입-지출)', num(await text('#sum-bal')), want.bal);
const card = await ev(`cardInfo()`);
check('카드 예정(11/1~11/30 카드 결제)', card.amount, 12000 + 5200 + 36000 + 1450 + 6500);
check('카드 출금일', card.dateText, '12월 15일');
// 카드 출금 예정을 누르면 그 사용 기간, 화살표로 지난·다음 출금분 기간으로 옮겨 간다
const cardRows = (f, t) => ev(`items.filter(i=>i.type==='out'&&i.pay==='card'&&i.date>='${f}'&&i.date<='${t}').length`);
const histNow = async () => [await text('#h-title'), await ev(`document.querySelectorAll('#h-list .item').length`)];
await ev(`document.getElementById('card-info').click()`); await sleep(400);
check('카드 예정 → 그 기간 카드 내역', await histNow(), ['12월 출금 · 11/1~11/30', await cardRows('2026-11-01', '2026-11-30')]);
check('카드 기간에서도 화살표가 보임', await ev(`getComputedStyle(document.getElementById('h-prev')).visibility`), 'visible');
await ev(`document.getElementById('h-prev').click()`); await sleep(300);
check('‹ 지난 출금분 기간', await histNow(), ['11월 출금 · 10/1~10/31', await cardRows('2026-10-01', '2026-10-31')]);
await ev(`document.getElementById('h-next').click(); document.getElementById('h-next').click()`); await sleep(300);
check('› 다음 출금분 기간(해 넘김)', await text('#h-title'), '2027년 1월 출금 · 12/1~12/31');
await shot('card-range');
check('긴 기간 제목이 잘리지 않음', await ev(`(()=>{const t=document.getElementById('h-title');return t.scrollWidth<=t.clientWidth})()`), true);
check('카드 기간을 옮겨도 보던 달은 그대로', await ev(`ym(cur)`), '2026-11');
await ev(`document.getElementById('hdlg').close()`); await sleep(200);
results.push(`INFO 홈 요약 줄: ${(await text('#summary')).replace(/\s+/g, ' ').trim()}`);
// 달력: 날마다 합계가 목록과 같은지
await ev(`document.querySelector('#list-mode button[data-lmode="cal"]').click()`); await sleep(500);
await shot('calendar');
const calSum = await ev(`(()=>{const m=items.filter(i=>i.date.startsWith('2026-11'));const by={};m.forEach(i=>{if(i.type==='out')by[i.date]=(by[i.date]||0)+i.amount});
  const cells=[...document.querySelectorAll('#cal-grid button[data-date]')].filter(b=>by[b.dataset.date]);return cells.length+'/'+Object.keys(by).length})()`);
check('달력: 지출 있는 날 모두 표시', calSum.split('/')[0], calSum.split('/')[1]);
await ev(`document.querySelector('#list-mode button[data-lmode="list"]').click()`); await sleep(300);
// 통계
await ev(`document.querySelector('[data-tab="stats"]').click()`); await sleep(2200);
await shot('stats');
check('통계 도넛 가운데(실지출)', num(await text('#donut-total')), want.netOut);
const groups = await ev(`[...document.querySelectorAll('#stats > li[data-cat]')].map(l=>Number(l.querySelector('.r b').textContent.replace(/[^\\d]/g,'')))`);
check('통계 묶음 합 = 도넛', groups.reduce((s, v) => s + v, 0), want.netOut);
const pays = await ev(`[...document.querySelectorAll('#pay-stats li[data-key]')].map(l=>[l.dataset.key, Number(l.querySelector('b').textContent.replace(/[^\\d]/g,''))])`);
check('결제수단별(정산 빼지 않음)', Object.fromEntries(pays), { cash: 8000, card: 12000 + 5200 + 36000 + 1450 + 6500, transfer: 500000 });
check('결제수단 합 = 총 지출', pays.reduce((s, [, v]) => s + v, 0), want.out);
const weeks = await ev(`weeklySpending(items, cur, true).map(w=>w.sum)`);
check('주별 합 = 실지출', weeks.reduce((s, v) => s + v, 0), want.netOut);
const bd = await ev(`budgetStatus(${want.netOut}, settings.budget, cur)`);
check('예산 초과 판정', [bd.over, bd.left], [true, 400000 - want.netOut]);
results.push(`INFO 예산 카드: ${(await text('#cmp-s3')).replace(/\s+/g, ' ').trim()}`);
// 내역 보기(그 달 전체) 합계
await ev(`document.querySelector('[data-tab="list"]').click(); document.getElementById('hist-open').click()`); await sleep(500);
await shot('history');
const hs = await text('#h-sum');
check('내역 보기 지출 = 홈 지출', num((hs.match(/지출([\d,]+)원/) || [])[1]), want.netOut);
check('내역 보기 건수(11월)', num((hs.match(/(\d+)건/) || [])[1]), 9);
await ev(`document.getElementById('h-close').click()`); await sleep(300);
// 지난달로 넘기기
await ev(`document.getElementById('prev').click()`); await sleep(500);
check('10월 지출', num(await text('#sum-out')), 20000);
await ev(`document.getElementById('next').click()`); await sleep(300);
// 연별
await ev(`document.querySelector('[data-tab="stats"]').click()`); await sleep(800);
await ev(`document.querySelector('#stats-mode button[data-mode="year"]').click()`); await sleep(2200);
await shot('stats-year');
check('연별 도넛(올해 실지출)', num(await text('#donut-total')), want.netOut + 20000);
await ev(`document.querySelector('#stats-mode button[data-mode="month"]').click()`); await sleep(500);

// ---- 7. CSV·백업 내려받기와 불러오기 ----
await ev(`document.querySelector('[data-tab="settings"]').click()`); await sleep(500);
await shot('settings');
await ev(`document.getElementById('export-csv').click(); document.getElementById('export-json').click()`); await sleep(600);
const dl = await ev(`window.__downloads`);
const csv = (dl.find((d) => d.name.endsWith('.csv')) || {}).text || '';
const rows = csv.replace(/^\uFEFF/, '').trim().split('\n');
check('CSV 줄 수(머리 + 내역)', rows.length, 1 + 10);
check('CSV 지출 합', rows.slice(1).filter((r) => r.includes('"지출"')).reduce((s, r) => s + Number(r.split('","')[6]), 0), want.out + 20000);
const backup = (dl.find((d) => d.name.endsWith('.json')) || {}).text || '';
check('백업 JSON 내역 수', (JSON.parse(backup || '{}').items || []).length, 10);
// 불러오기: 내역 하나 지운 뒤 백업 파일로 교체 → 원래대로
await ev(`items = items.slice(1); save(); render()`);
await ev(`(()=>{const f=new File([${JSON.stringify(backup)}],'가계부-백업.json',{type:'application/json'});const dt=new DataTransfer();dt.items.add(f);const inp=document.getElementById('import-file');inp.files=dt.files;inp.dispatchEvent(new Event('change'));})()`);
await sleep(600);
await shot('import-confirm');
results.push(`INFO 불러오기 확인 문구: ${(await text('#cdlg-msg')).replace(/\n/g, ' ')}`);
await ev(`document.getElementById('cdlg-yes').click()`); await sleep(600);
check('백업 불러오기 뒤 내역 수', await ev(`items.length`), 10);
check('백업 불러오기 뒤 설정(예산·카드·고정지출)', await ev(`[settings.budget, settings.cardDay, settings.fixed.length]`), [400000, 15, 1]);

// ---- 8. 밝은 모드와 좁은 화면 ----
await ev(`settings.theme='light'; saveSettings(); applyTheme && applyTheme(); render()`); await sleep(400);
await ev(`document.querySelector('[data-tab="list"]').click()`); await sleep(400);
await shot('home-light');
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 2, mobile: true });
await sleep(400);
const overflow = await ev(`(()=>{const w=document.documentElement.clientWidth;return [...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>w+1&&!e.closest('#cmp-track,#h-chips,dialog')}).map(e=>e.id||e.className||e.tagName).slice(0,8)})()`);
check('좁은 화면(320px)에서 옆으로 넘치는 요소 없음', overflow, []);
await shot('home-320');
await ev(`document.getElementById('fab').click()`); await sleep(400);
await shot('record-320');
await ev(`document.getElementById('dlg').close()`);
// 가장 긴 카드 기간 제목(해 넘김, 18일 시작)도 320px에서 넘치지 않고 화살표가 보이는지
await ev(`settings.cardStart = 18; saveSettings(); render(); document.getElementById('card-info').click()`); await sleep(300);
await ev(`document.getElementById('h-next').click()`); await sleep(300);
await shot('card-range-320');
check('320px 긴 카드 기간 제목', await ev(`(()=>{const w=document.documentElement.clientWidth,t=document.getElementById('h-title'),n=document.getElementById('h-next').getBoundingClientRect();return [t.textContent, t.scrollWidth<=t.clientWidth, n.right<=w]})()`), ['2027년 1월 출금 · 11/18~12/17', true, true]);

results.push(`INFO 페이지 오류: ${errors.length ? errors.join(' | ') : '없음'}`);
console.log(results.join('\n'));
ws.close(); ch.kill(); srv.close();
console.log(`${'한 달 시나리오'}: 통과 ${results.filter((r) => r.startsWith('PASS')).length}, 실패 ${results.filter((r) => r.startsWith('FAIL')).length} (화면: ${out})`);
setTimeout(() => process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0), 300);
