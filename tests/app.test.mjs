// 실행: npm test  (node --test tests/)
// 모든 문자·알림 예시는 가짜 값이다. 실제 카드번호, 이름, 가맹점을 넣지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, loadStore } from './harness.mjs';

const app = loadApp();
const parse = (text) => app.ctx.parseSms(text);
const stamp = (t) => `[알림 2026-11-03 ${t}]\n`;   // 안드로이드 앱이 알림 앞에 붙이는 도착 시각 줄

// 한 번 분석해서 상태·가맹점·시각을 한 줄 문자열로
function analyze(text, items = []) {
  app.setItems(items);
  app.ctx.analyzeSms(text);
  // smsRows는 let이라 vm 안에서 읽고, 배열은 vm 바깥 것으로 옮겨 담아야 deepEqual이 맞다
  return Array.from(app.run('smsRows')).map((r) => `${r.status}:${r.merchant}:${r.time}`);
}

test('카드 승인: 우리카드 형식', () => {
  const r = parse(stamp('11:21') + '● 우리카드 이용안내\n우리승인\n12,300원 일시불\n11/03 11:20\n테스트철도공사');
  assert.deepEqual([r.type, r.amount, r.merchant, r.date, r.time, r.cancel, r.bank], ['out', 12300, '테스트철도공사', '2026-11-03', '11:20', false, undefined]);
  assert.equal(r.whenFromText, true);
});

test('카드 승인: 금액이 먼저이고 승인시각이 아래에 있는 형식', () => {
  const r = parse(stamp('06:43') + 'KB국민체크\n승인\n3,000원\n테스트상점B\n승시각 11/03 06:42'.replace('승시각', '승인시각'));
  assert.deepEqual([r.amount, r.merchant, r.time], [3000, '테스트상점B', '06:42']);
});

test('카드 앱 알림: 누적 금액은 금액으로 읽지 않는다', () => {
  const r = parse(stamp('11:21') + '승인내역\n[일시불.승인]11/03 11:20\n12,300원 / 누적:319,974원\n테스트철도공사');
  assert.deepEqual([r.amount, r.merchant, r.time], [12300, '테스트철도공사', '11:20']);
});

test('카드 앱 알림: 제목의 금액 + "카드 | 가맹점(일시불)" 본문 형식', () => {
  const r = parse(stamp('16:32') + '32,420원 결제\n테스트카드 | 테스트몰(테스트페이)(일시불)');
  assert.deepEqual([r.type, r.amount, r.merchant, r.inst, r.time], ['out', 32420, '테스트몰(테스트페이)', 0, '16:32']);
  const t = parse(stamp('16:32') + '8,000원 결제\n테스트카드 | 테스트상점(3개월)');
  assert.deepEqual([t.amount, t.merchant, t.inst], [8000, '테스트상점', 3]);
});

test('입출금: 제목의 금액 + "이름 → 입출금통장" 본문 형식', () => {
  const inn = parse(stamp('09:14') + '입금 30,000원\n테스트인 → 입출금통장(1234)\n잔액 152,327원');
  assert.deepEqual([inn.type, inn.bank, inn.amount, inn.merchant, inn.time], ['in', true, 30000, '테스트인', '09:14']);
  const out = parse(stamp('09:20') + '출금 12,000원\n입출금통장(1234) → 테스트상점\n잔액 140,327원');
  assert.deepEqual([out.type, out.amount, out.merchant], ['out', 12000, '테스트상점']);
});

test('입출금통장이라는 말만 있고 입금·출금 표시가 없으면 읽지 않는다', () => {
  assert.equal(parse(stamp('09:14') + '테스트인 → 입출금통장\n잔액 152,327원'), null);
});

test('카드 취소는 cancel로 읽는다', () => {
  const r = parse(stamp('12:00') + '우리카드 승인취소\n5,000원\n11/03 11:59\n테스트카페');
  assert.equal(r.cancel, true);
  assert.equal(r.amount, 5000);
});

test('입출금: 여러 줄 입금 (계좌번호 줄, 잔액 줄)', () => {
  const r = parse(stamp('09:00') + '[KB]11/03 08:59\n123-**-456789\n김테스트\n입금\n50,000원\n잔액 1,234,567원');
  assert.deepEqual([r.type, r.bank, r.amount, r.merchant, r.time, r.review], ['in', true, 50000, '김테스트', '08:59', false]);
});

test('입출금: 한 줄 출금', () => {
  const r = parse(stamp('09:47') + '[출금] 네이버페이충전 20,000원 11/03 09:46');
  assert.deepEqual([r.type, r.amount, r.merchant, r.time], ['out', 20000, '네이버페이충전', '09:46']);
});

test('입출금: 잔액이 같은 줄에 붙어 있어도 가맹점을 읽는다', () => {
  const r = parse(stamp('09:47') + '[출금] 신한 테스트카페 4,500원 11/03 09:46 잔액 100,000원');
  assert.deepEqual([r.amount, r.merchant], [4500, '테스트카페']);
});

test('입출금: 금액 뒤의 글(급여)을 상대방으로 쓴다', () => {
  const r = parse(stamp('10:01') + '[Web발신]\nKB국민은행 11/03 10:00 입금 1,500,000원 급여\n잔액 2,000,000원');
  assert.deepEqual([r.type, r.amount, r.merchant], ['in', 1500000, '급여']);
});

test('입출금: 잔액 숫자를 금액으로 읽지 않는다', () => {
  const r = parse(stamp('09:10') + '입금 50,000원\n잔액 9,999,999원\n홍테스트');
  assert.equal(r.amount, 50000);
});

test('입출금: 상대방이 없으면 입금/출금으로 적는다', () => {
  const r = parse(stamp('09:10') + '[출금] 20,000원 11/03 09:09');
  assert.equal(r.merchant, '출금');
});

test('입출금: "입출금통장"의 출금을 방향으로 읽지 않는다', () => {
  const r = parse(stamp('09:10') + '입출금통장 입금 300,000원\n홍테스트');
  assert.equal(r.type, 'in');
});

test('입출금: 카드대금 출금은 확인 대상(review)이다', () => {
  const r = parse(stamp('09:10') + '카드대금 출금 450,000원\n잔액 300,000원');
  assert.equal(r.review, true);
});

test('입출금: 입금취소·정정·오류는 읽지 않는다', () => {
  assert.equal(parse(stamp('09:10') + '입금취소 50,000원'), null);
  assert.equal(parse(stamp('09:10') + '출금 정정 50,000원 잔액 1,000원'), null);
});

test('결제와 무관한 글은 읽지 않는다', () => {
  assert.equal(parse(stamp('09:10') + '(광고) 쿠폰이 도착했어요 10,000원 할인'), null);
});

test('연도 추정: 아직 오지 않은 날짜는 작년으로 본다', () => {
  const r = parse('[Web발신]\n우리승인\n1,000원 일시불\n12/20 10:00\n테스트상점');
  assert.equal(r.date, '2025-12-20');
});

// ---- 중복 판정 ----
const have = (extra) => ({ id: 1, type: 'out', amount: 12300, category: '교통', pay: 'card', date: '2026-11-03', time: '11:20', memo: '테스트철도공사', smsKey: 'k', ...extra });
const card = (t, amt = '12,300원') => stamp(t) + `승인내역\n[일시불.승인]11/03 ${t}\n${amt} / 누적:1원\n테스트철도공사`;

test('중복: 이미 있는 같은 시각의 결제', () => {
  assert.deepEqual(analyze(card('11:20'), [have()]), ['dup:테스트철도공사:11:20']);
});
test('중복: 1분·2분 차이는 같은 결제, 3분은 별개', () => {
  assert.equal(analyze(card('11:21'), [have()])[0].split(':')[0], 'dup');
  assert.equal(analyze(card('11:22'), [have()])[0].split(':')[0], 'dup');
  assert.equal(analyze(card('11:23'), [have()])[0].split(':')[0], 'new');
});
test('중복: 금액이 다르면 별개', () => {
  assert.equal(analyze(card('11:20', '3,000원'), [have()])[0].split(':')[0], 'new');
});
test('중복: 수입과 지출은 서로 중복이 아니다', () => {
  const t = stamp('11:20') + '[입금] 테스트철도공사 12,300원 11/03 11:20';
  assert.equal(analyze(t, [have()])[0].split(':')[0], 'new');
});
test('중복: 한꺼번에 쌓인 문자+앱 알림(1분 차이)은 한 건만', () => {
  const sms = stamp('11:20') + '[Web발신] ● 우리카드 이용안내\n우리승인\n12,300원 일시불\n11/03 11:20\n테스트철도공사';
  const out = analyze(sms + '\n' + card('11:21'));
  assert.deepEqual(out.map((s) => s.split(':')[0]), ['new', 'again']);
});
test('중복: 다른 금액을 같은 분에 결제하면 둘 다 새 내역', () => {
  const t = stamp('11:20') + '우리승인\n12,300원 일시불\n11/03 11:20\n테스트철도공사\n' + stamp('11:20') + '우리승인\n3,000원 일시불\n11/03 11:20\n테스트편의점';
  assert.deepEqual(analyze(t).map((s) => s.split(':')[0]), ['new', 'new']);
});

// ---- 취소 ----
test('취소: 가계부에 있는 결제를 지우도록 표시한다', () => {
  const t = stamp('12:00') + '우리카드 승인취소\n12,300원\n11/03 11:59\n테스트철도공사';
  assert.equal(analyze(t, [have({ time: '11:20' })])[0].split(':')[0], 'remove');
});
test('취소: 같은 묶음 안의 승인과 취소는 서로 상쇄한다', () => {
  const ok = stamp('11:20') + '우리승인\n12,300원 일시불\n11/03 11:20\n테스트철도공사';
  const cancel = stamp('11:30') + '우리카드 승인취소\n12,300원\n11/03 11:29\n테스트철도공사';
  assert.deepEqual(analyze(ok + '\n' + cancel).map((s) => s.split(':')[0]).sort(), ['offset', 'offset']);
});
test('취소: 원결제가 없으면 missing', () => {
  const t = stamp('12:00') + '우리카드 승인취소\n99,000원\n11/03 11:59\n테스트상점';
  assert.equal(analyze(t)[0].split(':')[0], 'missing');
});

// ---- 고정지출과의 중복 ----
const fixedItem = (extra) => ({ id: 2, type: 'out', amount: 4900, category: '문화/여가', pay: 'card', date: '2026-11-01', memo: '넷플릭스', fixedId: 'f1', ...extra });
const bank = (day, merchant) => `[알림 2026-11-0${day} 09:10]\n[출금] ${merchant} 4,900원 11/0${day} 09:10`;
test('고정지출: 같은 날 같은 금액이어도 처음 보는 이름이면 합칠지 묻는다', () => {
  assert.equal(analyze(bank(1, '테스트상점'), [fixedItem()])[0].split(':')[0], 'fixed');
  assert.equal(analyze(bank(1, '넷플릭스코리아'), [fixedItem()])[0].split(':')[0], 'dup');   // 이름이 닮으면 묻지 않는다
});
test('고정지출: 구독 서비스의 한글·영문 이름은 같은 이름으로 본다', () => {
  const same = app.run('sameName');
  assert.equal(same('넷플릭스', 'NETFLIX.COM'), true);
  assert.equal(same('스포티파이', 'Spotify'), true);
  assert.equal(same('디즈니플러스', 'DISNEYPLUS'), true);
  assert.equal(same('유튜브 프리미엄', 'GOOGLE*YOUTUBE'), true);
  assert.equal(same('넷플릭스', 'Spotify'), false);
  assert.equal(analyze(bank(2, 'NETFLIX.COM'), [fixedItem()])[0].split(':')[0], 'dup');   // 하루 늦게 온 영문 알림도 같은 결제
});
test('고정지출: 구독일에 우연히 같은 금액인 커피는 묻고, 합치지 않으면 이름도 배우지 않는다', () => {
  const f = { id: 'f1', name: '영상구독', amount: 9900 };
  app.setFixed([f]);
  const coffee = '[알림 2026-11-01 09:10]\n● 테스트카드 이용안내\n테스트승인\n9,900원 일시불\n11/01 09:10\n테스트카페';
  assert.equal(analyze(coffee, [fixedItem({ amount: 9900, memo: '영상구독' })])[0].split(':')[0], 'fixed');
  assert.equal(f.alias, undefined);
  app.setFixed([]);
});
test('고정지출: 알림이 먼저 들어온 경우 합치는 이름 기준 (autoApplyFixed는 화면 코드라 기준만 확인)', () => {
  const match = app.run('fixedNameMatch');
  assert.equal(match({ alias: '삼성화재' }, '보험비', '삼성화재해상'), true);
  assert.equal(match({}, '영상구독', '테스트카페'), false);
  assert.equal(match({}, '넷플릭스', '넷플릭스코리아'), true);
});
test('고정지출: 하루 차이는 이름이 닮을 때만', () => {
  assert.equal(analyze(bank(2, '테스트상점'), [fixedItem()])[0].split(':')[0], 'new');
  assert.equal(analyze(bank(2, '넷플릭스코리아'), [fixedItem()])[0].split(':')[0], 'dup');
});
test('고정지출: 이미 알림과 합쳐진 내역(smsKey 있음)은 고정지출로 다시 합치지 않는다', () => {
  const linked = fixedItem({ smsKey: 'x', time: '09:10' });
  const other = '[알림 2026-11-01 15:00]\n[출금] 다른가게 4,900원 11/01 15:00';   // 같은 금액이지만 다른 시각의 별개 결제
  assert.equal(analyze(other, [linked])[0].split(':')[0], 'new');
  assert.equal(analyze(bank(1, '넷플릭스'), [linked])[0].split(':')[0], 'dup');     // 같은 시각이면 시각 기준으로 중복
});

// 고정지출 이름('보험비')과 알림 이름('삼성화재')이 다른 경우: 알림 이름(alias)으로 알아본다
const bill = (day, merchant, amount) => `[알림 2026-11-0${day} 09:10]\n[출금] ${merchant} ${amount.toLocaleString('ko-KR')}원 11/0${day} 09:10`;
const insItem = (extra) => ({ id: 3, type: 'out', amount: 50000, category: '고정비', pay: 'transfer', date: '2026-11-01', memo: '보험비', fixedId: 'f2', ...extra });
const status = (text, list) => analyze(text, list)[0].split(':')[0];
test('고정지출 알림 이름: 이름이 맞으면 3일 안의 밀린 출금과 바뀐 금액도 같은 결제', () => {
  app.setFixed([{ id: 'f2', name: '보험비', amount: 50000, alias: '삼성화재' }]);
  assert.equal(status(bill(3, '삼성화재해상', 52000), [insItem()]), 'fixed');    // 이틀 밀리고 금액도 다르다: 합칠지 묻는다
  assert.equal(status(bill(3, '삼성화재', 50000), [insItem()]), 'dup');          // 이틀 밀렸어도 금액이 같으면 묻지 않고 합친다
  // 시험의 '오늘'이 11/03이라 그 뒤 날짜는 작년으로 읽힌다. 그래서 고정지출 날짜를 앞당겨 거리를 잰다
  assert.equal(status(bill(1, '삼성화재', 50000), [insItem({ date: '2026-10-27' })]), 'dup');   // 5일 차이까지 (설·추석 연휴)
  assert.equal(status(bill(1, '삼성화재', 50000), [insItem({ date: '2026-10-26' })]), 'new');   // 6일은 다른 결제
  assert.equal(status(bill(3, '현대해상', 52000), [insItem()]), 'new');          // 이름이 다르면 그대로
  app.setFixed([{ id: 'f2', name: '보험비', amount: 50000 }]);                     // 이름을 모르면 같은 날 같은 금액일 때만 짝이고, 처음 보는 이름이라 묻는다
  assert.equal(status(bill(3, '삼성화재', 52000), [insItem()]), 'new');
  assert.equal(status(bill(1, '삼성화재', 50000), [insItem()]), 'fixed');
  app.setFixed([]);
});
test('고정지출 알림 이름: 같은 보험사 보험이 둘이면 금액이 같은 쪽과 합친다', () => {
  app.setFixed([{ id: 'f2', name: '보험A', amount: 30000, alias: '삼성생명' }, { id: 'f3', name: '보험B', amount: 50000, alias: '삼성생명' }]);
  const a = insItem({ id: 3, amount: 30000, memo: '보험A' }), b = insItem({ id: 4, amount: 50000, memo: '보험B', fixedId: 'f3' });
  app.setItems([a, b]);
  app.ctx.analyzeSms(bill(3, '삼성생명', 50000));
  assert.equal(app.run('smsRows[0].dupOf.id'), 4);
  app.setFixed([]);
});
test('고정지출 알림 이름: 합칠 때 실제 날짜·금액으로 맞추고, 이름을 모르면 배운다', () => {
  const f = { id: 'f2', name: '보험비', amount: 50000 };
  app.setFixed([f]);
  const d = insItem();
  app.setItems([d]);
  app.ctx.analyzeSms(bill(1, '삼성화재', 50000));
  app.run('mergeFixedSms(smsRows[0].dupOf, smsRows[0])');
  assert.deepEqual([d.date, d.time, d.amount, !!d.smsKey, f.alias], ['2026-11-01', '09:10', 50000, true, '삼성화재']);
  app.setItems([insItem({ id: 5 })]);   // 다음 출금: 이틀 밀리고 금액이 바뀌어도 배운 이름으로 알아본다
  app.ctx.analyzeSms(bill(3, '삼성화재', 51200));
  app.run('mergeFixedSms(smsRows[0].dupOf, smsRows[0])');
  const e = app.run('items[0]');
  assert.deepEqual([e.date, e.amount, f.alias], ['2026-11-03', 51200, '삼성화재']);   // 이미 아는 이름은 바꾸지 않는다
  app.setFixed([]);
});
test('고정지출 알림 이름: 알림이 먼저 들어온 경우에도 같은 기준으로 찾는다', () => {
  const sms = (extra) => ({ id: 9, type: 'out', amount: 52000, category: '고정비', pay: 'transfer', date: '2026-11-03', memo: '삼성화재해상', smsKey: 'k', ...extra });
  const find = (f, list, claimed = []) => { app.setItems(list); const r = app.ctx.smsItemForFixed(f, '2026-11-01', new Set(claimed)); return r && r.id; };
  const f = { id: 'f2', name: '보험비', amount: 50000, alias: '삼성화재' };
  assert.equal(find(f, [sms()]), 9);
  assert.equal(find({ ...f, alias: undefined }, [sms()]), null);                               // 이름을 모르면 금액·날짜가 맞아야
  assert.equal(find({ ...f, alias: undefined }, [sms({ amount: 50000, date: '2026-11-01' })]), 9);
  assert.equal(find(f, [sms({ fixedId: 'f9' })]), null);                                        // 이미 다른 고정지출과 합친 알림은 아니다
  const s = sms(); assert.equal(find(f, [s], [s]), null);                                       // 이번에 이미 쓴 알림도 아니다
});
test('고정지출 알림 이름: 금액이 다른 짝은 묻는다 (결제대행으로 나간 다른 결제를 삼키지 않게)', () => {
  const sub = { id: 3, type: 'out', amount: 13500, category: '구독', pay: 'card', date: '2026-11-01', memo: '넷플릭스', fixedId: 'f4' };
  app.setFixed([{ id: 'f4', name: '넷플릭스', amount: 13500, alias: '네이버페이' }]);
  assert.equal(status(bill(3, '네이버페이', 89000), [sub]), 'fixed');
  assert.equal(app.run('smsRows[0].include'), false);   // 체크하지 않으면 합치고, 체크하면 따로 넣는다
  app.setFixed([]);
});
test('고정지출 알림 이름: 합치기로 확인한 금액이 다르면 고정지출 금액도 새 금액으로 (값이 오른 구독)', () => {
  const f = { id: 'f6', name: '넷플릭스', amount: 13500, alias: 'NETFLIX.COM' };
  app.setFixed([f]);
  const d = fixedItem({ id: 7, amount: 13500, fixedId: 'f6' });
  app.setItems([d]);
  app.ctx.analyzeSms('[알림 2026-11-01 09:10]\n[출금] NETFLIX.COM 17,000원 11/01 09:10');
  assert.equal(app.run('smsRows[0].status'), 'fixed');   // 금액이 다르니 먼저 묻는다
  app.run('mergeFixedSms(smsRows[0].dupOf, smsRows[0])');   // 사용자가 합치기로 확인
  assert.deepEqual([d.amount, f.amount], [17000, 17000]);
  app.setFixed([]);
});
test('카테고리 자동 분류: 공과금 출금(전기·가스·수도·난방·관리비)은 고정비', () => {
  app.setItems([]);
  for (const n of ['한국전력공사', '한전', '테스트도시가스', '상수도사업본부', '테스트지역난방공사', '아파트관리비']) assert.equal(app.ctx.guessCategory(n), '고정비', n);
});
test('카테고리 자동 분류: 전각 글자(ＫＦＣ, ２)와 한글로 찍힌 편의점, 흔한 가게', () => {
  app.setItems([]);
  const g = (n) => app.ctx.guessCategory(n);
  for (const n of ['ＫＦＣ테스트점', '주식회사 케이에프씨', '롯데리아 테스트점', '맘스터치 테스트점', '지에스25 테스트점', '테스트소바&해물칼국', '차이나테스트', '테스트반점', '테스트매점２ 국수'])
    assert.equal(g(n), '식비', n);
  assert.equal(g('테스트제과점'), '카페/간식');
  assert.equal(g('번개장터'), '쇼핑');
  assert.equal(g('AK PLAZA 테스트'), '쇼핑');
  assert.equal(g('구글페이먼트코리아'), '문화/여가');
  assert.equal(g('HOYOVERSE'), '문화/여가');
  assert.equal(g('ANTHROPIC CLAUDE'), '구독');
});
test('외화 결제: 원화 금액 없이 외화만 있는 승인 알림을 읽고, 원화 금액은 비워 둔다', () => {
  const p = (t) => { const r = parse(t); return r && `${r.fx}|${r.amount}|${r.merchant}|${r.date} ${r.time}`; };
  assert.equal(p(stamp('11:27') + '우리카드 해외승인\nUSD22.22\n11/03 11:26\nTESTSHOP* CLAUDE'), 'USD 22.22|0|TESTSHOP* CLAUDE|2026-11-03 11:26');
  assert.equal(p(stamp('11:21') + '테스트카드 해외승인 USD 5.46 11/03 11:20 TESTGAME'), 'USD 5.46|0|TESTGAME|2026-11-03 11:20');
  assert.equal(p(stamp('11:21') + '해외결제 JPY 1,200 11/03 11:20 테스트상점'), 'JPY 1,200|0|테스트상점|2026-11-03 11:20');
  assert.equal(p(stamp('11:21') + '[해외승인] US$9.99\n11/03 11:20\nTESTAPP'), 'USD 9.99|0|TESTAPP|2026-11-03 11:20');
  // 원화 금액이 있으면 지금처럼 원화로 읽는다 (외화 표시는 없다)
  assert.equal(parse(stamp('11:21') + '우리카드 해외승인 7,200원 11/03 11:20 TESTGAME').fx, undefined);
  // 승인·결제가 아닌 외화 글은 읽지 않는다
  assert.equal(parse(stamp('11:21') + '오늘 환율 USD 1,350 11/03 11:20'), null);
});
test('외화 결제: 확인 창에서 원화 금액을 넣기 전엔 체크되지 않고, 넣은 뒤 메모에 외화 금액이 남으며, 같은 알림은 이미 있어요', () => {
  const t = stamp('11:27') + '우리카드 해외승인\nUSD22.22\n11/03 11:26\nTESTSHOP';
  app.setItems([]);
  app.ctx.analyzeSms(t);
  assert.deepEqual([app.run('smsRows[0].status'), app.run('smsRows[0].include')], ['new', false]);
  app.run('smsRows[0].amount = 29983');
  const item = app.run('smsItem(smsRows[0], 1)');
  assert.deepEqual([item.amount, item.memo, item.pay], [29983, 'TESTSHOP (USD 22.22)', 'card']);
  app.setItems([item]);
  app.ctx.analyzeSms(t);
  assert.equal(app.run('smsRows[0].status'), 'dup');
});
test('1원 인증 입금은 기본으로 넣지 않는다 (체크하면 넣을 수 있고, 이자 같은 큰 입금은 그대로)', () => {
  const rows = (t) => { app.setItems([]); app.ctx.analyzeSms(t); return Array.from(app.run('smsRows')).map((r) => `${r.amount}:${r.include}`); };
  assert.deepEqual(rows(stamp('10:05') + '[입금] 테스트인 1원 11/03 10:05'), ['1:false']);
  assert.deepEqual(rows(stamp('09:26') + '[입금] 예금결산 144원 11/03 09:26'), ['144:true']);
});
test('카테고리 자동 분류: 의원 없이 진료과 이름만 찍혀도 의료 (피부과는 미용이 아니다)', () => {
  app.setItems([]);
  for (const n of ['연세피부과', '강남피부과의원', '밝은안과', '바른내과', '튼튼정형외과', '맑은이비인후과', '우리소아청소년과', '하늘산부인과',
    '테스트비뇨의학과', '테스트정신건강의학과', '테스트보건소', '테스트검진센터']) assert.equal(app.ctx.guessCategory(n), '의료', n);
  assert.equal(app.ctx.guessCategory('미소피부클리닉'), '미용/관리');   // 피부관리실도 쓰는 이름
  assert.equal(app.ctx.guessCategory('테스트피부관리'), '미용/관리');
  assert.equal(app.ctx.guessCategory('테스트청과'), '장보기');          // '○○과'로 끝나도 의료가 아니다
  assert.equal(app.ctx.guessCategory('테스트제과'), '카페/간식');      // 제과점은 간식 (의료가 아니다)
});
test('고정지출 알림 이름: 백업 복원 때 앞뒤 공백을 떼고, 비어 있으면 버린다', () => {
  const st = loadStore();
  const clean = (alias) => st.run(`cleanFixed(${JSON.stringify({ id: 'f1', name: '보험비', amount: 5000, day: 3, since: '2026-01', category: '고정비', alias })})`).alias;
  assert.equal(clean('  삼성화재 '), '삼성화재');
  assert.equal(clean('   '), undefined);
  assert.equal(clean(undefined), undefined);
});
test('고정지출 결제 알림이 와요: 백업 복원 때 true만 남긴다', () => {
  const st = loadStore();
  const clean = (alert) => st.run(`cleanFixed(${JSON.stringify({ id: 'f1', name: '넷플릭스', amount: 5000, day: 3, since: '2026-01', alert })})`).alert;
  assert.equal(clean(true), true);
  assert.equal(clean('yes'), undefined);
  assert.equal(clean(undefined), undefined);
});
test('고정지출 결제 알림이 와요: 알림이 열흘 넘게 안 오면 그달은 그만 찾는다(나중에 스위치를 꺼도 지난 것이 한꺼번에 들어가지 않게)', async () => {
  const { loadWithFixed } = await import('./harness.mjs');
  const f = { id: 'f1', name: '넷플릭스', amount: 13500, day: 1, since: '2026-10', category: '구독', pay: 'card', alert: true };
  const { ctx, run, setNow } = loadWithFixed([f]);
  setNow(new Date('2026-10-05T09:00:00')); run('autoApplyFixed()');
  assert.equal(ctx.settings.applied['f1:2026-10'], undefined);   // 아직 기다리는 중
  setNow(new Date('2026-10-12T09:00:00')); run('autoApplyFixed()');
  assert.equal(ctx.settings.applied['f1:2026-10'], true);        // 열흘이 지나 그만 찾음
  f.alert = undefined; run('autoApplyFixed()');
  assert.equal(run('items.length'), 0);                           // 스위치를 꺼도 10월 것을 넣지 않는다
});

// ---- 공휴일 ----
const holiday = (d) => app.run(`holidayName('${d}')`);
test('공휴일: 고정 날짜', () => {
  assert.equal(holiday('2026-01-01'), '신정');
  assert.equal(holiday('2026-06-06'), '현충일');
  assert.equal(holiday('2026-12-25'), '성탄절');
});
test('공휴일: 음력 (설날·추석·부처님오신날)', () => {
  assert.equal(holiday('2026-02-17'), '설날');
  assert.equal(holiday('2026-09-25'), '추석');
  assert.equal(holiday('2026-05-24'), '부처님오신날');
  assert.equal(holiday('2025-01-29'), '설날');
  assert.equal(holiday('2024-09-17'), '추석');
});
test('공휴일: 대체공휴일 (주말과 겹칠 때)', () => {
  assert.equal(holiday('2026-03-02'), '대체공휴일(삼일절)');
  assert.equal(holiday('2026-05-25'), '대체공휴일(부처님오신날)');
  assert.equal(holiday('2026-08-17'), '대체공휴일(광복절)');
  assert.equal(holiday('2026-10-05'), '대체공휴일(개천절)');
  assert.equal(holiday('2025-03-03'), '대체공휴일(삼일절)');
  assert.equal(holiday('2024-02-12'), '대체공휴일(설날)');
  assert.equal(holiday('2024-05-06'), '대체공휴일(어린이날)');
});
test('공휴일: 어린이날과 부처님오신날이 겹치면 다음 평일이 대체', () => {
  assert.equal(holiday('2025-05-05'), '어린이날');
  assert.equal(holiday('2025-05-06'), '대체공휴일(부처님오신날)');
});
test('공휴일: 추석 연휴의 일요일 겹침', () => {
  assert.equal(holiday('2025-10-08'), '대체공휴일(추석)');
});
test('공휴일: 임시공휴일·선거일 표', () => {
  assert.equal(holiday('2025-01-27'), '임시공휴일');
  assert.equal(holiday('2026-06-03'), '지방선거일');
});
test('공휴일: 평범한 날은 비어 있다', () => {
  assert.equal(holiday('2026-11-03'), '');
  assert.equal(holiday('2026-03-03'), '');
});
test('공휴일: 2026년에는 대체공휴일 포함 정확히 이 날들이다', () => {
  const days = app.run('[...holidaysOf(2026).keys()].sort().join(" ")');
  assert.equal(days, [
    '2026-01-01', '2026-02-16', '2026-02-17', '2026-02-18', '2026-03-01', '2026-03-02', '2026-05-05', '2026-05-24', '2026-05-25',
    '2026-06-03', '2026-06-06', '2026-08-15', '2026-08-17', '2026-09-24', '2026-09-25', '2026-09-26', '2026-10-03', '2026-10-05',
    '2026-10-09', '2026-12-25',
  ].join(' '));
});

test('통계 비교: 지난 달 전체와 비교 (이미 끝난 달)', () => {
  const list = [
    { type: 'out', amount: 100, date: '2020-02-03' }, { type: 'out', amount: 50, date: '2020-02-28' },
    { type: 'in', amount: 999, date: '2020-02-10' },      // 수입은 더하지 않는다
    { type: 'out', amount: 7, date: '2020-01-30' },        // 다른 달
  ];
  const r = app.ctx.previousSpending(list, new Date(2020, 2, 1), false);
  assert.deepEqual([r.prev, r.running], [150, false]);
});

test('통계 비교: 진행 중인 달은 지난달의 같은 날짜까지만 더한다', () => {
  // 시계가 2026-11-03으로 고정되어 있다: 10월은 3일까지만
  const list = [
    { type: 'out', amount: 100, date: '2026-10-02' }, { type: 'out', amount: 40, date: '2026-10-03' },
    { type: 'out', amount: 500, date: '2026-10-20' },
  ];
  const r = app.ctx.previousSpending(list, new Date(2026, 10, 1), false);
  assert.deepEqual([r.prev, r.running], [140, true]);
});

test('통계 비교: 연별은 작년과 비교하고, 진행 중인 해는 같은 날짜까지만', () => {
  const list = [
    { type: 'out', amount: 10, date: '2025-01-05' }, { type: 'out', amount: 20, date: '2025-11-03' },
    { type: 'out', amount: 300, date: '2025-11-04' }, { type: 'out', amount: 400, date: '2024-03-01' },
  ];
  const now = app.ctx.previousSpending(list, new Date(2026, 5, 1), true);
  assert.deepEqual([now.prev, now.running], [30, true]);
  const past = app.ctx.previousSpending(list, new Date(2025, 5, 1), true);
  assert.deepEqual([past.prev, past.running], [400, false]);
});

test('통계 비교: 카테고리별 지난 기간 합계', () => {
  const list = [
    { type: 'out', amount: 100, category: '식비', date: '2020-02-03' }, { type: 'out', amount: 50, category: '식비', date: '2020-02-20' },
    { type: 'out', amount: 70, category: '카페', date: '2020-02-10' }, { type: 'in', amount: 999, category: '급여', date: '2020-02-10' },
    { type: 'out', amount: 5, category: '식비', date: '2020-01-30' },
  ];
  assert.deepEqual({ ...app.ctx.previousByCategory(list, new Date(2020, 2, 1), false) }, { 식비: 150, 카페: 70 });
});

test('내역 검색: 낱말이 모두 들어 있는 내역만, 최신순', () => {
  const list = [
    { id: 1, type: 'out', amount: 4500, category: '카페', memo: '테스트카페', pay: 'card', date: '2026-11-02' },
    { id: 2, type: 'out', amount: 12000, category: '식비', memo: '테스트식당', pay: 'cash', date: '2026-11-03' },
    { id: 3, type: 'out', amount: 4500, category: '카페', memo: '테스트카페', pay: 'card', date: '2025-05-10' },
    { id: 4, type: 'in', amount: 100000, category: '용돈', memo: '용돈', date: '2026-11-01' },
  ];
  const ids = (q) => Array.from(app.ctx.searchItems(list, q), (i) => i.id);   // vm 안의 배열은 바깥 배열과 구조가 같아도 달라서 옮겨 담는다
  assert.deepEqual(ids('테스트카페'), [1, 3]);                 // 최신순
  assert.deepEqual(ids('카페 2025'), [3]);                    // 낱말은 모두 맞아야 한다
  assert.deepEqual(ids('4,500원'), [1, 3]);                   // 금액은 쉼표·원을 붙여도 찾는다
  assert.deepEqual(ids('12000'), [2]);
  assert.deepEqual(ids('2026-11-0'), [2, 1, 4]);              // 날짜 일부로도 찾는다
  assert.deepEqual(ids('수입'), [4]);
  assert.deepEqual(ids('현금'), [2]);                         // 결제수단
  assert.deepEqual(ids('   '), []);                           // 빈 검색어는 아무것도 보여 주지 않는다
  assert.deepEqual(ids('없는말'), []);
});

test('시각 표기와 돌려서 고르는 칸의 변환', () => {
  const c = app.ctx;
  assert.equal(c.timeLabel('00:05'), '오전 12:05');   // 자정은 오전 12시
  assert.equal(c.timeLabel('12:30'), '오후 12:30');   // 정오는 오후 12시
  assert.equal(c.timeLabel('15:07'), '오후 3:07');
  assert.equal(c.timeLabel(''), '');
  assert.deepEqual({ ...c.timeToWheel('15:07') }, { ap: 1, h12: 3, m: 7 });
  assert.deepEqual({ ...c.timeToWheel('00:00') }, { ap: 0, h12: 12, m: 0 });
  assert.equal(c.wheelToTime(0, 12, 0), '00:00');
  assert.equal(c.wheelToTime(1, 12, 30), '12:30');
  assert.equal(c.wheelToTime(1, 3, 7), '15:07');
});

test('시각 변환: 하루 1440분 모두 왕복해도 같다', () => {
  const c = app.ctx;
  for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m++) {
    const v = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    const w = c.timeToWheel(v);
    assert.equal(c.wheelToTime(w.ap, w.h12, w.m), v);
  }
});

test('날짜 표기와 월별 일 수', () => {
  const c = app.ctx;
  assert.equal(c.dateLabel('2026-11-06'), '2026년 11월 6일 (금)');
  assert.equal(c.dateLabel('2026-11-01'), '2026년 11월 1일 (일)');
  assert.equal(c.dateLabel('2026-11-06', false), '11월 6일 (금)');   // 연도를 뺀 짧은 표기
  assert.equal(c.dateLabel(''), '');
  assert.equal(app.run('daysInMonth(2026, 2)'), 28);   // 평년 2월
  assert.equal(app.run('daysInMonth(2028, 2)'), 29);   // 윤년 2월
  assert.equal(app.run('daysInMonth(2026, 4)'), 30);
  assert.equal(app.run('daysInMonth(2026, 12)'), 31);
});

test('금액 한글 읽기', () => {
  const k = app.ctx.koreanMoney;
  assert.equal(k(1), '일원');
  assert.equal(k(10), '십원');
  assert.equal(k(100), '백원');
  assert.equal(k(1000), '천원');          // 천·백·십 앞의 '일'은 읽지 않는다
  assert.equal(k(10000), '일만원');       // 만·억 앞은 '일'을 읽는다
  assert.equal(k(50000), '오만원');
  assert.equal(k(150000), '십오만원');
  assert.equal(k(1000000), '백만원');
  assert.equal(k(12345), '일만 이천삼백사십오원');
  assert.equal(k(372000), '삼십칠만 이천원');
  assert.equal(k(100000000), '일억원');
  assert.equal(k(123456789), '일억 이천삼백사십오만 육천칠백팔십구원');
  assert.equal(k(1000000000000), '일조원');
  assert.equal(k(0), '');
  assert.equal(k(-5), '');
  assert.equal(k(NaN), '');
  assert.equal(k(1e16), '');               // 너무 크면 읽지 않는다
});

test('주별 지출: 한 달을 7일씩 끊어 지출만 더한다', () => {
  const list = [
    { type: 'out', amount: 10, date: '2026-02-01' }, { type: 'out', amount: 20, date: '2026-02-07' },
    { type: 'out', amount: 5, date: '2026-02-08' }, { type: 'out', amount: 3, date: '2026-02-28' },
    { type: 'in', amount: 999, date: '2026-02-10' },      // 수입은 더하지 않는다
    { type: 'out', amount: 7, date: '2026-03-01' },        // 다른 달
  ];
  const w = Array.from(app.run('weeklySpending(' + JSON.stringify(list) + ', new Date(2026, 1, 1))'));
  assert.deepEqual(w.map((x) => [x.from, x.to, x.sum]), [[1, 7, 30], [8, 14, 5], [15, 21, 0], [22, 28, 3]]);
  const m = Array.from(app.run('weeklySpending([], new Date(2026, 0, 1))'));
  assert.deepEqual([m.length, m[4].from, m[4].to], [5, 29, 31]);   // 31일인 달은 5주, 마지막 주는 말일까지
});

test('카테고리 합치기: 주거/통신·보험은 고정비로 옮기고, 색도 옛 이름으로 찾아진다 (불러오기 쪽은 화면 코드라 브라우저에서 확인)', () => {
  assert.deepEqual(['쇼핑', '문화/여가', '주거/통신', '보험', '식비'].map((c) => app.run(`catName('${c}')`)), ['쇼핑', '문화/여가', '고정비', '고정비', '식비']);
  assert.equal(app.run("color('보험')"), app.run("color('고정비')"));
});
test('카테고리 자동 분류: 통신·보험은 고정비, 구독 서비스는 구독, 영화는 문화/여가, 쇼핑몰은 쇼핑', () => {
  app.setItems([]);   // 앞선 시험이 넣어 둔 내역(같은 가맹점 이름)이 분류에 끼어들지 않게 비운다
  const g = (m) => app.run(`guessCategory('${m}')`);
  assert.deepEqual(['SK텔레콤', '삼성화재', '테스트 월세', 'KT'].map(g), ['고정비', '고정비', '고정비', '고정비']);
  assert.deepEqual(['넷플릭스', '롯데시네마', '쿠팡', '스포티파이'].map(g), ['구독', '문화/여가', '쇼핑', '구독']);
  assert.equal(g('KTX 예매'), '기타');   // KT가 들어 있어도 철도 이름은 통신으로 보지 않는다
  assert.equal(g('스타벅스'), '카페/간식');
});

test('카테고리 자동 분류: 겹치는 이름은 구체적인 규칙이 먼저', () => {
  app.setItems([]);
  const g = (m) => app.run(`guessCategory('${m}')`);
  const cases = {
    // 편의점은 이름에 마트가 있어도 식비, 대형마트·식품몰은 장보기
    '이마트24 테스트점': '식비', 'GS25 테스트점': '식비', 'GS리테일': '식비', 'CU 테스트점': '식비',
    '이마트 테스트점': '장보기', '홈플러스 테스트점': '장보기', '테스트동네마트': '장보기', '마켓컬리': '장보기',
    '쿠팡프레시': '장보기', '쿠팡 로켓프레시': '장보기', '쿠팡': '쇼핑', '다이소 테스트점': '쇼핑',
    '테스트스마트스토어': '기타',   // '스마트'의 마트는 마트가 아니다
    // 빵집·떡집·디저트는 카페/간식, 식사 대용(떡볶이·토스트·샌드위치)은 식비
    '파리바게뜨 테스트점': '카페/간식', '동네빵집': '카페/간식', '테스트떡방': '카페/간식', '테스트베이커리': '카페/간식',
    '배스킨라빈스': '카페/간식', '설빙 테스트점': '카페/간식', '테스트도넛': '카페/간식', '테스트마카롱': '카페/간식',
    '테스트떡볶이': '식비', '테스트토스트': '식비', '테스트샌드위치': '식비', '테스트떡갈비': '식비',
    // 미용/관리, 피부과는 의료
    '올리브영 테스트점': '미용/관리', '테스트미용실': '미용/관리', '테스트네일': '미용/관리', '테스트피부관리': '미용/관리',
    '테스트피부과의원': '의료',
    '메가박스 테스트점': '문화/여가',   // '메가'가 들어 있어도 카페가 아니다
  };
  assert.deepEqual(Object.fromEntries(Object.keys(cases).map((m) => [m, g(m)])), cases);
});

test('카테고리 자동 분류 우선순위: 이름 규칙 > 규칙에 없는 가게의 지난 내역(옛 이름은 새 이름으로) > 기타', () => {
  const out = (memo, category, date = '2026-11-01') => ({ type: 'out', amount: 1000, memo, category, date });
  app.setItems([
    out('이마트 테스트점', '쇼핑'),            // 생활용품이라 한 번 쇼핑으로 고친 내역
    out('테스트상점', '카페', '2026-10-01'),   // 옛 이름으로 남은 내역
    out('테스트상점2', '식비', '2026-10-01'), out('테스트상점2', '미용/관리', '2026-11-02'),   // 가장 최근 것을 따른다
    out('테스트상점3 3개월 할부', '교통'),     // 할부 표기는 떼고 같은 가게로 본다
    { type: 'in', amount: 1000, memo: '테스트 급여', category: '용돈', date: '2026-11-01' },
    { type: 'in', amount: 1000, memo: '테스트엄마', category: '용돈', date: '2026-11-01' },
  ]);
  const g = (m, t = 'out') => app.run(`guessCategory('${m}', '${t}')`);
  assert.equal(g('이마트 테스트점'), '장보기');   // 규칙이 지난 내역보다 먼저
  assert.equal(g('테스트상점'), '카페/간식');
  assert.equal(g('테스트상점2'), '미용/관리');
  assert.equal(g('테스트상점3'), '교통');
  assert.equal(g('처음보는가게'), '기타');
  assert.equal(g(''), '기타');
  assert.equal(g('테스트 급여', 'in'), '급여');
  assert.equal(g('테스트엄마', 'in'), '용돈');
  assert.equal(g('테스트상점', 'in'), '기타');     // 수입·지출 내역은 서로 섞지 않는다
});

test('카테고리 구성: 묶음 5개·색은 그대로, 새 카테고리는 묶음 색을 같이 쓰고 아이콘은 모두 다르다', () => {
  const c = app.ctx;
  const groups = Array.from(app.run('GROUPS'));
  assert.deepEqual(groups.map((g) => g.color), ['#f2a65a', '#5b9bf0', '#e585b5', '#4fbfae', '#8e99ad']);
  const outs = Array.from(app.run('CATEGORIES.out'));
  for (const cat of outs) assert.equal(groups.filter((g) => g.cats.includes(cat)).length, 1, cat);   // 모든 카테고리가 묶음 하나에만
  assert.deepEqual(['카페', '카페/간식', '장보기', '식비'].map((x) => app.run(`groupOf('${x}')`)), Array(4).fill('먹고 마시기'));
  assert.equal(app.run("groupOf('미용/관리')"), '쇼핑/여가');
  assert.equal(app.run("color('장보기')"), app.run("color('식비')"));
  assert.equal(app.run("color('미용/관리')"), app.run("color('쇼핑')"));
  assert.equal(app.run("catName('카페')"), '카페/간식');
  assert.equal(app.run("catIcon('카페')"), app.run("catIcon('카페/간식')"));
  const icons = outs.map((x) => app.run(`ICONS['${x}']`));
  assert.ok(icons.every(Boolean));
  assert.equal(new Set(icons).size, icons.length);
});

test('통계: 옛 카페 내역도 카페/간식과 같은 묶음으로 월별·연별 합계에 들어간다', () => {
  const list = [
    { type: 'out', amount: 100, category: '카페', date: '2025-10-03' },
    { type: 'out', amount: 200, category: '카페/간식', date: '2025-10-05' },
    { type: 'out', amount: 300, category: '장보기', date: '2025-10-06' },
    { type: 'out', amount: 400, category: '미용/관리', date: '2025-03-01' },
    { type: 'out', amount: 50, category: '쇼핑', date: '2025-10-07' },
  ];
  const byGroup = (byCat) => {
    const r = {};
    for (const [cat, a] of Object.entries(byCat)) { const g = app.run(`groupOf('${cat}')`); r[g] = (r[g] || 0) + a; }
    return r;
  };
  // 월: 2025-11을 볼 때 지난달(10월) 합계
  assert.deepEqual(byGroup({ ...app.ctx.previousByCategory(list, new Date(2025, 10, 1), false) }), { '먹고 마시기': 600, '쇼핑/여가': 50 });
  // 연: 2026년을 볼 때 지난해(2025) 합계 (올해가 진행 중이라 오늘 11/03까지만 센다)
  assert.deepEqual(byGroup({ ...app.ctx.previousByCategory(list, new Date(2026, 0, 1), true) }), { '먹고 마시기': 600, '쇼핑/여가': 450 });
});

test('불러오기: 저장된 옛 카페 내역과 정산이 가리키는 카테고리를 새 이름으로 바꿔 저장한다', () => {
  const saved = [
    { id: 1, type: 'out', amount: 4500, category: '카페', memo: '테스트카페', date: '2026-11-01' },
    { id: 2, type: 'in', amount: 3000, category: '정산', forCat: '카페', memo: '테스트', date: '2026-11-02' },
    { id: 3, type: 'out', amount: 9000, category: '주거/통신', memo: '', date: '2026-11-02' },
    { id: 4, type: 'out', amount: 7000, category: '장보기', memo: '', date: '2026-11-02' },
  ];
  const s = loadStore({ 'ledger.v1': JSON.stringify(saved) });
  assert.deepEqual(Array.from(s.run('items'), (i) => [i.category, i.forCat]),
    [['카페/간식', undefined], ['정산', '카페/간식'], ['고정비', undefined], ['장보기', undefined]]);
  const stored = JSON.parse(s.store['ledger.v1']);   // 바꾼 것을 저장해 둔다
  assert.deepEqual(stored.map((i) => i.category), ['카페/간식', '정산', '고정비', '장보기']);
  assert.equal(stored[1].forCat, '카페/간식');
});

test('백업 복원: 옛 카페는 카페/간식으로, 새 카테고리는 그대로, 모르는 이름은 기타로', () => {
  const s = loadStore();
  const clean = (i) => s.run(`cleanItem(${JSON.stringify(i)}, 0)`);
  const base = { id: 1, type: 'out', amount: 1000, date: '2026-11-01' };
  assert.equal(clean({ ...base, category: '카페' }).category, '카페/간식');
  assert.equal(clean({ ...base, category: '장보기' }).category, '장보기');
  assert.equal(clean({ ...base, category: '미용/관리' }).category, '미용/관리');
  assert.equal(clean({ ...base, category: '없는이름' }).category, '기타');
  assert.equal(clean({ ...base, type: 'in', category: '정산', forCat: '카페' }).forCat, '카페/간식');
  const fixed = s.run(`cleanFixed(${JSON.stringify({ id: 'f1', name: '테스트', amount: 5000, day: 3, since: '2026-01', category: '카페' })})`);
  assert.equal(fixed.category, '카페/간식');
});

test('문자 나누기: 도착 시각 줄은 뒤따르는 ●로 시작하는 본문과 한 통으로 둔다', () => {
  const text = '[알림 2026-11-03 12:31]\n● 테스트카드 이용안내\n테스트승인\n12,000원 일시불\n11/03 12:30\n테스트식당';
  assert.equal(app.ctx.splitSms(text).length, 1);
  assert.equal(app.ctx.splitSms(text + '\n[알림 2026-11-03 13:05]\n4,500원 결제\n테스트카드 | 테스트카페(일시불)').length, 2);
});

test('합계: 정산(돌려받은 돈)은 지출과 수입에서 빼고, 합계는 그대로', () => {
  const list = [
    { type: 'out', amount: 60000, category: '식비' }, { type: 'out', amount: 4000, category: '교통' },
    { type: 'in', amount: 2000000, category: '급여' }, { type: 'in', amount: 40000, category: '정산' },
  ];
  const t = app.run('totalsOf(' + JSON.stringify(list) + ')');
  assert.deepEqual([t.out, t.inc, t.settle, t.netOut, t.netIn, t.bal], [64000, 2040000, 40000, 24000, 2000000, 1976000]);
  const over = app.run("totalsOf([{ type: 'out', amount: 1000, category: '식비' }, { type: 'in', amount: 5000, category: '정산' }])");
  assert.equal(over.netOut, 0);   // 돌려받은 돈이 지출보다 커도 지출은 0 아래로 내려가지 않는다
});

test('주별 지출: 실지출 보기는 그 주에 돌려받은 정산을 뺀다', () => {
  const list = [
    { type: 'out', amount: 60000, date: '2026-02-02', category: '식비' },
    { type: 'in', amount: 40000, date: '2026-02-05', category: '정산' },      // 같은 주(1~7일)
    { type: 'in', amount: 99999, date: '2026-02-06', category: '급여' },      // 정산이 아닌 수입은 빼지 않는다
    { type: 'out', amount: 1000, date: '2026-02-20', category: '교통' },
    { type: 'in', amount: 5000, date: '2026-02-21', category: '정산' },       // 지출보다 커도 0 아래로는 안 간다
  ];
  const gross = Array.from(app.run('weeklySpending(' + JSON.stringify(list) + ', new Date(2026, 1, 1))')).map((w) => w.sum);
  const net = Array.from(app.run('weeklySpending(' + JSON.stringify(list) + ', new Date(2026, 1, 1), true)')).map((w) => w.sum);
  assert.deepEqual(gross, [60000, 0, 1000, 0]);
  assert.deepEqual(net, [20000, 0, 0, 0]);
});

test('월 예산: 남은 돈, 쓴 비율, 하루에 쓸 수 있는 돈', () => {
  const b = (spent, budget, y, m, t) => app.run(`budgetStatus(${spent}, ${budget}, new Date(${y}, ${m}, 1), '${t}')`);
  // 이번 달(11월) 3일: 오늘 포함 28일 남음. 남은 돈 258,000 -> 하루 9,200원(100원 단위 내림)
  const now = b(342000, 600000, 2026, 10, '2026-11-03');
  assert.deepEqual([now.left, now.over, now.daysLeft, now.perDay], [258000, false, 28, 9200]);
  assert.equal(Math.round(now.ratio * 100), 57);
  // 예산을 넘으면 남은 돈은 음수, 하루 가능 금액은 0
  const over = b(650000, 600000, 2026, 10, '2026-11-03');
  assert.deepEqual([over.left, over.over, over.perDay], [-50000, true, 0]);
  // 지난 달은 남은 날이 없고, 다음 달은 한 달 전체(30일)로 나눈다
  assert.equal(b(100000, 600000, 2026, 9, '2026-11-03').daysLeft, 0);
  const next = b(0, 300000, 2026, 10, '2026-10-20');
  assert.deepEqual([next.daysLeft, next.perDay], [30, 10000]);
});

test('토스 결제 알림: 적립 포인트가 아니라 "결제 금액:" 줄의 금액과 "에서" 앞의 가맹점을 읽는다', () => {
  const t = stamp('17:37') + '[토스] 테스트떡방에서 페이스페이로 결제하고 2,000원 받았어요.\n- 결제 금액: 13,337원\n- 받은 혜택: 20% 적립\n- 적립 포인트: 2,000원';
  const r = parse(t);
  assert.deepEqual([r.type, r.amount, r.merchant, r.date, r.time, r.cancel], ['out', 13337, '테스트떡방', '2026-11-03', '17:37', false]);
  // 금액이 한 줄에 이름표 없이 있는 예전 형식은 그대로 첫 금액을 쓴다
  const old = parse(stamp('16:32') + '32,420원 결제\n테스트카드 | 테스트몰(일시불)');
  assert.deepEqual([old.amount, old.merchant], [32420, '테스트몰']);
});

test('자동 입력 기준: 글 안의 시각이 있거나 결제 즉시 도착하는 앱 알림(토스 형식)이면 시각을 믿는다', () => {
  const toss = stamp('17:37') + '[토스] 테스트떡방에서 페이스페이로 결제하고 2,000원 받았어요.\n- 결제 금액: 13,337원';
  const pipe = stamp('16:32') + '32,420원 결제\n테스트카드 | 테스트몰(일시불)';
  const text = stamp('12:31') + '● 테스트카드 이용안내\n테스트승인\n12,000원 일시불\n11/03 12:30\n테스트식당';
  assert.deepEqual([parse(toss), parse(pipe), parse(text)].map((r) => [r.whenFromText, r.timeTrusted]), [[false, true], [false, true], [true, true]]);
  // 시각도 없고 즉시 도착 형식도 아닌 알림은 도착 시각을 믿지 않는다 (확인 후 넣는다)
  const vague = parse(stamp('09:10') + '테스트상점 결제 4,900원');
  assert.deepEqual([vague.whenFromText, vague.timeTrusted], [false, false]);
});
