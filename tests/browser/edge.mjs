// 경계 상황 시험: 날짜(연말·31일·2월), 입력, 저장·복구, 보안(HTML 주입), CSV 이스케이프, 성능, 뒤로가기, 오프라인
// 실행: npm run test:browser (크롬이 필요해요. 다른 곳에 있으면 CHROME 환경 변수로 경로를 알려 주세요)
// 화면은 임시 폴더에 찍혀요. 데이터는 모두 가짜 값이에요
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

import os from 'node:os';
import { fileURLToPath } from 'node:url';
const root = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = process.argv[3] || path.join(os.tmpdir(), 'ledger-browser-test-edge');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
fs.mkdirSync(out, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(d); } });
}).listen(0);
const port = srv.address().port;
const prof = fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'e2e2-'));
const ch = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9336', `--user-data-dir=${prof}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let list;
for (let i = 0; i < 50 && !list; i++) { try { list = await (await fetch('http://127.0.0.1:9336/json')).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); let errors = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') errors.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text || '').slice(0, 220)); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error((r.result.exceptionDetails.exception?.description || 'eval error').slice(0, 300)); return r.result?.result?.value; };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(r.result.data, 'base64')); };
const results = [];
const check = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` — 기대 ${JSON.stringify(want)}, 실제 ${JSON.stringify(got)}`}`); };
const info = (s) => results.push('INFO ' + s);
const num = (s) => Number(String(s).replace(/[^\d-]/g, '')) || 0;

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 860, deviceScaleFactor: 1, mobile: true });
let scriptId = null;
// 새 페이지를 시계·데이터와 함께 연다. raw를 주면 저장소에 그 글자를 그대로 넣는다(깨진 데이터 시험)
async function boot({ at, items = [], settings = {}, raw = null, keep = false }) {
  if (scriptId) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
  const [y, mo, d, h, mi] = at.split(/[-T:]/).map(Number);
  const seed = raw !== null ? `localStorage.setItem('ledger.v1', ${JSON.stringify(raw)});`
    : `localStorage.setItem('ledger.v1', ${JSON.stringify(JSON.stringify(items.map((i, n) => ({ id: 1000 + n, pay: 'card', ...i }))))});
       localStorage.setItem('ledger.settings.v1', ${JSON.stringify(JSON.stringify({ theme: 'dark', npDismissed: true, backupSnooze: '2099-01-01', catV: 3, ...settings }))});`;
  scriptId = (await send('Page.addScriptToEvaluateOnNewDocument', { source: `(()=>{const R=Date,base=new R(${y},${mo - 1},${d},${h},${mi},0).getTime(),t0=R.now();
class D extends R{constructor(...a){a.length?super(...a):super(base+(R.now()-t0))}static now(){return base+(R.now()-t0)}}window.Date=D;})();
try{localStorage.setItem('ledger.cardPeek.v1','{"learned":true}')}catch(e){}
if(!sessionStorage.getItem('seeded')){${keep ? '' : 'localStorage.removeItem("ledger.preRestore.v1");'}${seed}sessionStorage.setItem('seeded','1');}
(()=>{const blobs=new Map();const oc=URL.createObjectURL.bind(URL);URL.createObjectURL=(b)=>{const u=oc(b);blobs.set(u,b);return u;};window.__downloads=[];const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){const b=blobs.get(this.href);if(b&&this.download){b.text().then(t=>window.__downloads.push({name:this.download,text:t}));return;}return click.call(this);};})();` })).result.identifier;
  try { await ev(`sessionStorage.removeItem('seeded'); 1`); } catch {}   // 이번 boot의 데이터를 새로 넣도록
  await send('Page.navigate', { url: `http://localhost:${port}/?t=${Math.random()}` });
  await sleep(1200);
}
const addUI = (o) => ev(`(async()=>{document.getElementById('fab').click();await new Promise(r=>setTimeout(r,250));
  const a=document.getElementById('amount');a.value=${JSON.stringify(String(o.amount))};a.dispatchEvent(new Event('input',{bubbles:true}));
  ${o.memo !== undefined ? `const m=document.getElementById('memo');m.value=${JSON.stringify(o.memo)};` : ''}
  document.querySelector('#form button[type=submit]').click();await new Promise(r=>setTimeout(r,300));return document.getElementById('dlg').open})()`);

// ===== 1. 다시 열어도 그대로 =====
await boot({ at: '2026-11-25T14:30' });
await addUI({ amount: 7700, memo: '다시열기시험' });
await send('Page.reload'); await sleep(1200);
check('다시 열어도 넣은 내역이 남음', await ev(`items.some(i=>i.memo==='다시열기시험' && i.amount===7700)`), true);

// ===== 2. 금액 입력 =====
await boot({ at: '2026-11-25T14:30' });
check('0원은 저장 안 됨(창이 그대로 열려 있음)', await addUI({ amount: '0', memo: 'zero' }), true);
check('0원일 때 금액 칸으로 돌아감', await ev(`document.activeElement.id`), 'amount');
await ev(`document.getElementById('dlg').close()`);
check('0원 내역 없음', await ev(`items.some(i=>i.memo==='zero')`), false);
await addUI({ amount: '12a,3b4원', memo: '글자섞임' });
check('글자 섞인 금액은 숫자만', await ev(`(items.find(i=>i.memo==='글자섞임')||{}).amount`), 1234);
await addUI({ amount: '9999999999', memo: '아주큰금액' });
check('아주 큰 금액 저장', await ev(`(items.find(i=>i.memo==='아주큰금액')||{}).amount`), 9999999999);
info(`아주 큰 금액의 홈 지출 표시: ${await ev(`document.getElementById('sum-out').textContent`)} · 한글 읽기: ${await ev(`(()=>{const a=document.getElementById('amount');a.value='9999999999';a.dispatchEvent(new Event('input',{bubbles:true}));return document.getElementById('amount-read').textContent})()`)}`);
await shot('big-amount');

// ===== 3. HTML 주입(보안) =====
const X = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';
await boot({ at: '2026-11-25T14:30',
  items: [{ type: 'out', amount: 5000, date: '2026-11-25', time: '10:00', category: '식비', memo: X, mood: 'need' },
          { type: 'in', amount: 3000, date: '2026-11-24', category: '정산', memo: X, forCat: '식비' }],
  settings: { cardDay: 15, cardStart: 1, budget: 100000, fixed: [{ id: 'f1', name: X, alias: X, amount: 9900, day: 28, since: '2026-11', category: '구독', pay: 'card', sub: true }] } });
await ev(`document.getElementById('hist-open').click()`); await sleep(300);
await ev(`(()=>{const q=document.getElementById('h-q');q.value=${JSON.stringify(X)};q.dispatchEvent(new Event('input',{bubbles:true}))})()`); await sleep(200);
await ev(`document.getElementById('h-close').click(); openFixedList()`); await sleep(300);
await ev(`document.getElementById('x-close').click(); openFixed(settings.fixed[0])`); await sleep(300);
await ev(`document.getElementById('fdlg').close(); document.querySelector('[data-tab="stats"]').click()`); await sleep(1200);
await ev(`openHistory({cat:'식비'})`); await sleep(300);
await ev(`document.getElementById('hdlg').close(); document.querySelector('[data-tab="list"]').click(); openSms(${JSON.stringify(`[Web발신]\n테스트승인\n4,000원 일시불\n11/25 11:00\n${X}`)})`); await sleep(400);
await ev(`document.getElementById('sms-add').click()`); await sleep(400);
await ev(`(async()=>{openDialog(items.find(i=>i.amount===5000));await new Promise(r=>setTimeout(r,200));document.getElementById('del').click()})()`); await sleep(400);
check('메모·고정지출 이름·검색어·문자 가맹점에 넣은 HTML이 실행되지 않음', await ev(`window.__xss||0`), 0);
await ev(`document.getElementById('toast-undo').click()`); await sleep(300);

// ===== 4. CSV 이스케이프 =====
const tricky = ['따옴표 "인용" 메모', '쉼표, 들어간 메모', '줄\n바꿈 메모', '이모지 🍜 메모', '=SUM(1,2)'];
await boot({ at: '2026-11-25T14:30', items: tricky.map((m, n) => ({ type: 'out', amount: 1000 + n, date: '2026-11-2' + n, time: '10:00', category: '식비', memo: m })) });
await ev(`document.querySelector('[data-tab="settings"]').click(); document.getElementById('export-csv').click()`); await sleep(500);
const csv = await ev(`(window.__downloads.find(d=>d.name.endsWith('.csv'))||{}).text||''`);
// 제대로 된 CSV 해석기로 다시 읽어서 메모가 그대로인지 본다
const parseCsv = (t) => { const rows = []; let row = [], f = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; } else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; } if (f || row.length) { row.push(f); rows.push(row); } return rows; };
const rows = parseCsv(csv.replace(/^\uFEFF/, ''));
check('CSV: 따옴표·쉼표·줄바꿈·이모지 메모가 그대로', rows.slice(1).map((r) => r[7]).sort(), [...tricky].sort());
info(`CSV 맨 앞 BOM(엑셀 한글 깨짐 방지): ${csv.charCodeAt(0) === 0xFEFF ? '있음' : '없음'} · '=SUM(1,2)' 메모가 엑셀에서 수식으로 실행될 수 있는지: ${rows.slice(1).some((r) => r[7].startsWith('=')) ? '그대로 = 로 시작함' : '막혀 있음'}`);

// ===== 5. 연말·연초 =====
await boot({ at: '2027-01-03T09:00', items: [
  { type: 'out', amount: 30000, date: '2026-12-20', time: '19:00', category: '식비', memo: '12월말' },
  { type: 'out', amount: 10000, date: '2026-12-31', time: '23:50', category: '식비', memo: '마지막날' },
  { type: 'out', amount: 5000, date: '2027-01-02', time: '12:00', category: '식비', memo: '새해' },
  { type: 'out', amount: 7000, date: '2026-11-20', time: '12:00', category: '식비', memo: '11월' }],
  settings: { cardDay: 15, cardStart: 18 } });
const ci = await ev(`cardInfo()`);
check('연초 카드 예정: 1/15 출금, 11/18~12/17 사용분(12/20은 다음 기간)', [ci.dateText, ci.period, ci.amount], ['1월 15일', '11/18~12/17', 7000]);
check('1월 홈 지출', num(await ev(`document.getElementById('sum-out').textContent`)), 5000);
await ev(`document.getElementById('prev').click()`); await sleep(300);
check('이전 달로 넘기면 2026년 12월', [await ev(`document.getElementById('month').textContent`), num(await ev(`document.getElementById('sum-out').textContent`))], ['2026년 12월', 40000]);
await ev(`document.getElementById('next').click()`); await sleep(200);
await ev(`openSms(${JSON.stringify('[Web발신]\n테스트승인\n8,800원 일시불\n12/31 23:55\n연말테스트')})`); await sleep(300);
check('1월에 붙여넣은 12/31 문자는 작년 날짜', await ev(`smsRows[0].date`), '2026-12-31');
await ev(`document.getElementById('sdlg').close()`);
await ev(`document.querySelector('[data-tab="stats"]').click()`); await sleep(1500);
info(`1월 통계의 지난달 비교 카드: ${(await ev(`document.getElementById('cmp-s1').textContent`)).replace(/\s+/g, ' ').trim()}`);
await ev(`document.querySelector('#stats-mode button[data-mode="year"]').click()`); await sleep(1500);
check('2027년 연별 실지출(1월만)', num(await ev(`document.getElementById('donut-total').textContent`)), 5000);

// ===== 6. 31일 고정지출과 2월 =====
await boot({ at: '2027-02-28T09:00', settings: { fixed: [{ id: 'f31', name: '말일구독', amount: 3100, day: 31, since: '2027-01', category: '구독', pay: 'card', sub: true }] } });
check('31일 고정지출: 1월 31일과 2월 28일에 들어감', await ev(`items.filter(i=>i.fixedId==='f31').map(i=>i.date).sort()`), ['2027-01-31', '2027-02-28']);
await boot({ at: '2028-02-29T09:00', settings: { fixed: [{ id: 'f31', name: '말일구독', amount: 3100, day: 31, since: '2028-02', category: '구독', pay: 'card', sub: true }] } });
check('윤년 2월: 2월 29일에 들어감', await ev(`items.filter(i=>i.fixedId==='f31').map(i=>i.date)`), ['2028-02-29']);

// ===== 7. 깨진 저장 데이터 =====
await boot({ at: '2026-11-25T14:30', raw: '{깨진' });
info(`깨진 데이터로 열었을 때 안내: ${(await ev(`document.getElementById('banner').textContent || ''`)).trim().slice(0, 120) || '(없음)'}`);
await addUI({ amount: 1000, memo: '깨진뒤입력' });
check('깨진 데이터 원본을 따로 보관(ledger.v1.broken)', await ev(`localStorage.getItem('ledger.v1.broken')`), '{깨진');
info(`깨진 데이터 보관본: ${await ev(`Object.keys(localStorage).filter(k=>k.includes('broken')||k.includes('bad')||k.includes('backup')).join(', ')||'(없음)'`)}`);
await shot('broken-storage');

// ===== 8. 잘못된 백업 파일 =====
await boot({ at: '2026-11-25T14:30', items: [{ type: 'out', amount: 1000, date: '2026-11-25', time: '10:00', category: '식비', memo: '원래' }] });
const importText = async (t) => { await ev(`(()=>{const f=new File([${JSON.stringify(t)}],'a.json');const dt=new DataTransfer();dt.items.add(f);const i=document.getElementById('import-file');i.files=dt.files;i.dispatchEvent(new Event('change'))})()`); await sleep(400); return ev(`[document.getElementById('cdlg').open ? document.getElementById('cdlg-msg').textContent : '', document.getElementById('cdlg-no').hidden, items.length]`); };
const closeNote = () => ev(`document.getElementById('cdlg').open && document.getElementById('cdlg-yes').click()`);
check('JSON이 아닌 파일: 안내만(확인 버튼 하나), 내역 그대로', await importText('이건 백업이 아니에요'), ['올바른 백업 파일이 아니에요.', true, 1]); await closeNote(); await sleep(200);
check('내역이 비어 있는 백업: 안내만, 내역 그대로', await importText('{"version":2,"items":[]}'), ['불러올 수 있는 내역이 없어요.', true, 1]); await closeNote(); await sleep(200);
const half = await importText(JSON.stringify({ version: 2, items: [{ type: 'out', amount: 500, date: '2026-11-01', category: '식비', memo: 'ok' }, { type: 'out', amount: -5, date: 'x' }] }));
check('반쯤 깨진 백업: 교체·취소를 묻고 제외 건수 안내', [half[1], half[0].includes('읽을 수 없는 1건')], [false, true]);
await ev(`document.getElementById('cdlg-no').click()`); await sleep(200);
check('취소하면 그대로', await ev(`items.map(i=>i.memo)`), ['원래']);

// ===== 9. 검색어 특수문자 =====
for (const q of ['(', '[', '*', '\\', '?', '.*', '원', ',', '  ']) {
  await ev(`(()=>{if(!document.getElementById('hdlg').open)document.getElementById('hist-open').click();const h=document.getElementById('h-q');h.value=${JSON.stringify(q)};h.dispatchEvent(new Event('input',{bubbles:true}))})()`);
}
await sleep(200);
check('검색어 특수문자로 오류 없음', errors.filter((e) => /search|RegExp|Invalid regular/.test(e)).length, 0);
await ev(`document.getElementById('hdlg').close()`);

// ===== 10. 뒤로가기로 창 닫기 =====
await ev(`document.getElementById('fab').click()`); await sleep(300);
await ev(`history.back()`); await sleep(400);
check('뒤로가기로 내역 추가 창이 닫힘', await ev(`document.getElementById('dlg').open`), false);
await ev(`document.getElementById('hist-open').click()`); await sleep(300);
await ev(`history.back()`); await sleep(400);
check('뒤로가기로 내역 보기 화면이 닫힘', await ev(`document.getElementById('hdlg').open`), false);

// ===== 11. 많은 내역(성능) =====
const big = []; const cats = ['식비', '카페/간식', '교통', '쇼핑', '장보기', '문화/여가', '고정비'];
for (let n = 0; n < 6000; n++) { const d = new Date(2025, 0, 1 + (n % 700)); big.push({ type: n % 25 ? 'out' : 'in', amount: 1000 + (n * 37) % 50000, date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, time: '12:00', category: n % 25 ? cats[n % cats.length] : '급여', memo: `가게${n % 300}`, mood: ['need', 'want', 'regret', ''][n % 4] || undefined }); }
await boot({ at: '2026-11-25T14:30', items: big, settings: { cardDay: 15, cardStart: 18, budget: 500000 } });
const perf = await ev(`(async()=>{const t=(f)=>{const s=performance.now();f();return Math.round(performance.now()-s)};
  const r={};r.home=t(()=>render());
  document.querySelector('[data-tab="stats"]').click();await new Promise(x=>setTimeout(x,50));r.stats=t(()=>render());
  document.querySelector('#stats-mode button[data-mode="year"]').click();r.year=t(()=>render());
  document.querySelector('#stats-mode button[data-mode="month"]').click();document.querySelector('[data-tab="list"]').click();
  r.hist=t(()=>{openHistory();});hist.all=true;r.histAll=t(()=>renderHistory());hist.q='가게1';r.search=t(()=>renderHistory());
  document.getElementById('hdlg').close();
  r.sms=t(()=>{analyzeSms('[Web발신]\\n테스트승인\\n4,000원 일시불\\n11/25 11:00\\n가게5')});
  r.save=t(()=>save());r.storageKB=Math.round(localStorage.getItem('ledger.v1').length/1024);return r})()`);
info(`내역 6,000건일 때 걸린 시간(ms): 홈 ${perf.home} · 통계 ${perf.stats} · 연별 ${perf.year} · 내역 보기 ${perf.hist} · 전체 기간 ${perf.histAll} · 검색 ${perf.search} · 문자 분석 ${perf.sms} · 저장 ${perf.save} · 저장 크기 ${perf.storageKB}KB`);
check('6,000건에서 화면마다 300ms 안쪽', Object.entries(perf).filter(([k, v]) => k !== 'storageKB' && v > 300).map(([k]) => k), []);

// ===== 12. 오프라인(서비스 워커) =====
await boot({ at: '2026-11-25T14:30', items: [{ type: 'out', amount: 1000, date: '2026-11-25', time: '10:00', category: '식비', memo: '오프라인' }] });
await sleep(1500);
const swReady = await ev(`navigator.serviceWorker.ready.then(r=>!!r.active)`);
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
await send('Page.reload'); await sleep(1500);
check('인터넷이 끊겨도 앱이 열림(서비스 워커)', [swReady, await ev(`typeof render === 'function' && document.getElementById('sum-out').textContent`)], [true, '1,000원']);
await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

info(`페이지 오류: ${errors.length ? [...new Set(errors)].join(' || ') : '없음'}`);
console.log(results.join('\n'));
ws.close(); ch.kill(); srv.close();
console.log(`${'경계 상황'}: 통과 ${results.filter((r) => r.startsWith('PASS')).length}, 실패 ${results.filter((r) => r.startsWith('FAIL')).length} (화면: ${out})`);
setTimeout(() => process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0), 300);
