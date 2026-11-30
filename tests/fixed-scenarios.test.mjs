// 고정지출과 실제 결제가 겹치는 흔한 상황을 9~11월 석 달 동안 흘려 본다.
// 안드로이드 자동 읽기(autoApplyPending)의 판단을 따라 하고, 확인 창이 뜨면 사용자가 맞게 고른다고 본다.
// 확인하는 것: 같은 결제가 두 번 들어가지 않는지, 다른 결제가 고정지출로 표시되지 않는지, 확인을 몇 번 받는지
// 모든 이름·금액은 가짜 값이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithFixed } from './harness.mjs';

const won = (n) => n.toLocaleString('ko-KR');
const p2 = (n) => String(n).padStart(2, '0');
function alertText(a) {   // bank: 계좌 출금 알림, 아니면 카드 승인 알림
  const [, m, d] = a.date.split('-').map(Number);
  const when = `${p2(m)}/${p2(d)} ${a.time}`;
  const stamp = `[알림 ${a.date} ${a.time}]\n`;
  return a.bank ? stamp + `[출금] ${a.merchant} ${won(a.amount)}원 ${when}` : stamp + `테스트승인\n${won(a.amount)}원 일시불\n${when}\n${a.merchant}`;
}

function play(sc, extra = {}) {
  const fixed = sc.fixed.map((f) => ({ category: '구독', pay: 'card', since: '2026-09', ...f, ...extra }));
  const { ctx, run, setNow } = loadWithFixed(sc.registerAt ? [] : fixed);
  const at = (date, time) => setNow(new Date(`${date}T${time}:00`));
  const openApp = (date, time) => { at(date, time); run('autoApplyFixed()'); };
  let asks = 0;
  for (const a of [...sc.events].sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time))) {
    if (sc.registerAt && !ctx.settings.fixed.length && `${a.date} ${a.time}` >= sc.registerAt) {
      ctx.settings.fixed = fixed;
      openApp(...sc.registerAt.split(' '));
    }
    openApp(a.date, a.time);
    run(`analyzeSms(${JSON.stringify(alertText(a))})`);
    const r = run('smsRows[0]');
    assert.ok(r, `읽지 못함: ${a.merchant}`);
    const sure = r.status === 'new' && !r.cancel && !r.review && (r.timeTrusted || r.bank) && r.merchant && r.amount > 0;
    if (r.status === 'dup' || r.status === 'again') {
      if (r.dupOf && r.dupOf.fixedId && !r.dupOf.smsKey) run('mergeFixedSms(smsRows[0].dupOf, smsRows[0])');
    } else if (r.status === 'fixed') {
      asks++;
      run(a.of ? 'mergeFixedSms(smsRows[0].dupOf, smsRows[0])' : `items.push(smsItem(smsRows[0], ${Date.now()}))`);
    } else {
      if (!sure) asks++;
      run(`items.push(smsItem(smsRows[0], ${Date.now()}))`);
    }
  }
  openApp('2026-11-30', '23:00');
  // 결과: 고정지출 달마다, 실제 결제가 있었는데 고정지출 자리(알림 표시 없음)가 남았으면 두 번, 다른 결제에 고정지출 표시가 붙었으면 잘못 표시
  const items = run('items');
  const problems = [];
  for (const f of ctx.settings.fixed) {
    for (const ym of ['2026-09', '2026-10', '2026-11']) {
      const real = sc.events.filter((e) => e.of === f.id && (e.month || e.date.slice(0, 7)) === ym);
      const tagged = items.filter((i) => i.fixedId === f.id && i.date.startsWith(ym));
      if (real.length && tagged.some((i) => !i.smsKey)) problems.push(`${ym} ${f.name}: 두 번 들어감`);
      for (const i of tagged.filter((x) => x.smsKey)) {
        if (!real.some((e) => i.smsKey.includes(e.merchant) && i.amount === e.amount)) problems.push(`${ym} ${f.name}: 다른 결제(${i.memo} ${won(i.amount)}원)가 고정지출로 표시됨`);
      }
    }
  }
  // 실제 결제인데 고정지출 표시가 안 붙은 것 (월-가게-금액)
  const untagged = sc.events.filter((e) => e.of && !items.some((i) => i.fixedId === e.of && i.smsKey && i.smsKey.includes(e.merchant) && i.amount === e.amount))
    .map((e) => `${e.date.slice(5, 7)}월 ${e.merchant} ${won(e.amount)}`);
  return { asks, problems, untagged, placeholders: items.filter((i) => i.fixedId && !i.smsKey).length, fixed: ctx.settings.fixed };
}

const months = (fn) => ['09', '10', '11'].map(fn);
const S = [
  { name: '넷플릭스: 알림엔 영문 NETFLIX.COM', asks: 0,
    fixed: [{ id: 'f1', name: '넷플릭스', amount: 13500, day: 15 }],
    events: months((m) => ({ date: `2026-${m}-15`, time: '09:00', merchant: 'NETFLIX.COM', amount: 13500, of: 'f1' })) },
  { name: '넷플릭스 값 인상: 인상한 달에만 묻고 고정지출 금액도 바뀐다', asks: 1, check: (f) => assert.equal(f[0].amount, 17000),
    fixed: [{ id: 'f1', name: '넷플릭스', amount: 13500, day: 15 }],
    events: [['09', 13500], ['10', 17000], ['11', 17000]].map(([m, v]) => ({ date: `2026-${m}-15`, time: '09:00', merchant: 'NETFLIX.COM', amount: v, of: 'f1' })) },
  { name: '통신비: 금액이 달마다 조금씩 달라 매번 묻는다', asks: 2,
    fixed: [{ id: 'f1', name: '통신비', amount: 55000, day: 25, category: '고정비', pay: 'transfer', alias: 'SK텔레콤' }],
    events: [['09', 25, 55000], ['10', 26, 57230], ['11', 25, 54870]].map(([m, d, v]) => ({ date: `2026-${m}-${d}`, time: '10:00', merchant: 'SK텔레콤', amount: v, bank: true, of: 'f1', month: `2026-${m}` })) },
  { name: '같은 보험사 보험 두 건(같은 날, 금액 다름): 첫 달만 묻는다', asks: 2,
    fixed: [{ id: 'f1', name: '실손보험', amount: 30000, day: 10, category: '고정비', pay: 'transfer' }, { id: 'f2', name: '종신보험', amount: 50000, day: 10, category: '고정비', pay: 'transfer' }],
    events: months((m) => [
      { date: `2026-${m}-10`, time: '08:00', merchant: '테스트생명', amount: 30000, bank: true, of: 'f1' },
      { date: `2026-${m}-10`, time: '08:01', merchant: '테스트생명', amount: 50000, bank: true, of: 'f2' }]).flat() },
  { name: '월세: 집주인 이름으로 이체, 주말로 이틀 밀림', asks: 1,
    fixed: [{ id: 'f1', name: '월세', amount: 500000, day: 1, category: '고정비', pay: 'transfer' }],
    events: [['09', '01'], ['10', '03'], ['11', '02']].map(([m, d]) => ({ date: `2026-${m}-${d}`, time: '09:00', merchant: '김집주인', amount: 500000, bank: true, of: 'f1', month: `2026-${m}` })) },
  { name: '쿠팡 와우와 그 앞뒤의 쿠팡 쇼핑: 쇼핑을 와우로 표시하지 않는다', asks: 0,
    fixed: [{ id: 'f1', name: '쿠팡와우', amount: 7890, day: 20 }],
    events: [...months((m) => ({ date: `2026-${m}-20`, time: '04:00', merchant: '쿠팡', amount: 7890, of: 'f1' })),
      { date: '2026-10-19', time: '21:00', merchant: '쿠팡', amount: 23400 },
      { date: '2026-10-21', time: '12:00', merchant: '쿠팡', amount: 41200 },
      { date: '2026-11-20', time: '13:00', merchant: '쿠팡', amount: 7890 }] },
  { name: '네이버페이로 내는 멤버십과 네이버페이 쇼핑: 첫 달만 묻는다', asks: 1,
    fixed: [{ id: 'f1', name: '네이버플러스', amount: 4900, day: 7 }],
    events: [...months((m) => ({ date: `2026-${m}-07`, time: '00:10', merchant: '네이버페이', amount: 4900, of: 'f1' })),
      { date: '2026-10-08', time: '20:00', merchant: '네이버페이', amount: 32000 }] },
  { name: '유튜브와 같은 날 우연히 같은 금액인 식당 결제', asks: 0,
    fixed: [{ id: 'f1', name: '유튜브 프리미엄', amount: 14900, day: 3 }],
    events: [...months((m) => ({ date: `2026-${m}-03`, time: '06:00', merchant: 'GOOGLE*YOUTUBE', amount: 14900, of: 'f1' })),
      { date: '2026-10-03', time: '19:00', merchant: '테스트식당', amount: 14900 }] },
  { name: '헬스장: 추석 연휴로 4일 밀림', asks: 0,
    fixed: [{ id: 'f1', name: '헬스장', amount: 99000, day: 24, category: '문화/여가', alias: '테스트짐' }],
    events: [['09', '28'], ['10', '24'], ['11', '24']].map(([m, d]) => ({ date: `2026-${m}-${d}`, time: '10:00', merchant: '테스트짐', amount: 99000, of: 'f1', month: `2026-${m}` })) },
  { name: '스포티파이: 해외 결제라 전날 밤에 영문 알림이 먼저 옴', asks: 0,
    fixed: [{ id: 'f1', name: '스포티파이', amount: 10900, day: 12 }],
    events: months((m) => ({ date: `2026-${m}-11`, time: '23:50', merchant: 'Spotify', amount: 10900, of: 'f1', month: `2026-${m}` })) },
  { name: '이미 결제된 뒤에 고정지출을 등록', asks: 0, registerAt: '2026-10-20 09:00',
    fixed: [{ id: 'f1', name: '디즈니플러스', amount: 9900, day: 15, since: '2026-10' }],
    events: ['10', '11'].map((m) => ({ date: `2026-${m}-15`, time: '09:00', merchant: 'DISNEYPLUS', amount: 9900, of: 'f1' })) },
  { name: '구독 두 개가 같은 날 같은 금액', asks: 0,
    fixed: [{ id: 'f1', name: '티빙', amount: 9900, day: 5, alias: '티빙' }, { id: 'f2', name: '웨이브', amount: 9900, day: 5, alias: '웨이브' }],
    events: months((m) => [
      { date: `2026-${m}-05`, time: '07:00', merchant: '티빙', amount: 9900, of: 'f1' },
      { date: `2026-${m}-05`, time: '07:05', merchant: '웨이브', amount: 9900, of: 'f2' }]).flat() },
];

for (const sc of S) {
  test(`고정지출 겹침: ${sc.name}`, () => {
    const r = play(sc);
    assert.deepEqual(r.problems, []);
    assert.equal(r.asks, sc.asks, '확인 받은 횟수');
    if (sc.check) sc.check(r.fixed);
  });
}

// '결제 알림이 와요'를 켠 고정지출: 날짜에 내역을 넣지 않고, 들어온 알림을 표시만 한다.
// 그래서 두 번 들어가는 일도, 물어볼 일도 없다. 표시는 금액이 같고 이름이 맞을 때만 붙인다(다른 결제를 고정지출로 표시하지 않으려고)
const UNTAGGED = {   // 표시가 안 붙는 게 맞는 것: 금액이 다르거나(값 인상·통신비) 이름을 모르는 경우(집주인 이름, 알림 이름 비움)
  '넷플릭스 값 인상: 인상한 달에만 묻고 고정지출 금액도 바뀐다': ['10월 NETFLIX.COM 17,000', '11월 NETFLIX.COM 17,000'],
  '통신비: 금액이 달마다 조금씩 달라 매번 묻는다': ['10월 SK텔레콤 57,230', '11월 SK텔레콤 54,870'],
  '같은 보험사 보험 두 건(같은 날, 금액 다름): 첫 달만 묻는다': ['09월 테스트생명 30,000', '09월 테스트생명 50,000', '10월 테스트생명 30,000', '10월 테스트생명 50,000', '11월 테스트생명 30,000', '11월 테스트생명 50,000'],
  '월세: 집주인 이름으로 이체, 주말로 이틀 밀림': ['09월 김집주인 500,000', '10월 김집주인 500,000', '11월 김집주인 500,000'],
  '네이버페이로 내는 멤버십과 네이버페이 쇼핑: 첫 달만 묻는다': ['09월 네이버페이 4,900', '10월 네이버페이 4,900', '11월 네이버페이 4,900'],
};
for (const sc of S) {
  test(`고정지출 겹침(결제 알림이 와요): ${sc.name}`, () => {
    const r = play(sc, { alert: true });
    assert.deepEqual(r.problems, []);
    assert.equal(r.placeholders, 0, '고정지출이 따로 넣은 내역');
    assert.equal(r.asks, 0, '확인 받은 횟수');
    assert.deepEqual(r.untagged, UNTAGGED[sc.name] || []);
  });
}
