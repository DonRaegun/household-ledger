// 문자·알림 해석과 중복 판정 (화면 없음)
// ---- 결제 문자 읽기 (붙여넣기 / 공유) ----
// 카드 승인 문자나 앱 알림에서 금액, 가맹점, 결제 시각을 읽어 입력을 돕는다.
// 카드번호와 이름은 읽지도 저장하지도 않는다. 읽은 결과는 확인 창에서 고친 뒤에만 반영된다.
// 문자 한 통이 시작되는 줄: 머리글('[이름] [시각]', '[Web발신]', '●') 또는 카드 이름+끝자리만 있는 줄('KB국민체크1234')
const SMS_START = /^\s*(\[[^\]\n]+\]\s*\[[^\]\n]+\]|\[Web발신\]|●|[가-힣A-Za-z]*(?:체크|카드|신용)[가-힣A-Za-z]*\d{3,4}\s*$)/i;
const SMS_WHEN = /(\d{1,2})[\/.\-](\d{1,2})\s+(\d{1,2}):(\d{2})/;     // '10/10 20:15', '10-10 20:15'
// 위에서부터 처음 맞는 규칙을 쓴다. 겹치는 이름은 구체적인 것을 앞에 둔다 (이마트24 > 이마트, 떡볶이 > 떡, 쿠팡프레시 > 쿠팡, 피부과 > 피부)
const CAT_GUESS = [
  // 편의점과 식사 대용 가게: 이름에 마트·빵·떡이 들어 있어도 식비
  [/편의점|GS25|GS리테일|지에스25|지에스리테일|CU|BGF|세븐일레븐|코리아세븐|이마트24|미니스톱|떡볶이|떡갈비|떡국|분식|토스트|샌드위치|써브웨이|SUBWAY|정육식당/, '식비'],
  [/카페|커피|스타벅스|투썸|이디야|메가MGC|메가엠지씨|빽다방|할리스|매머드|컴포즈|더벤티|파스쿠찌|엔제리너스|폴바셋|빵|베이커리|제과|파리바게|뚜레쥬르|떡|디저트|도넛|도너츠|던킨|크리스피|아이스크림|배스킨|베스킨|빙수|설빙|마카롱|케이크|와플|젤라또/, '카페/간식'],
  // 카드 알림엔 '의원' 없이 진료과 이름만 찍히는 일이 많다. '○○과'로 끝나면 의료로 보면 청과·제과까지 걸려서 이름을 하나씩 적는다.
  // 피부과는 아래 미용/관리의 '피부'보다 먼저 의료로 잡는다 ('피부클리닉'은 피부관리실도 쓰는 이름이라 미용/관리)
  [/병원|의원|약국|치과|한의원|피부과|안과|내과|외과|이비인후과|소아과|소아청소년과|산부인과|비뇨기과|비뇨의학과|신경과|정신건강의학과|가정의학과|재활의학과|보건소|검진센터/, '의료'],
  [/올리브영|미용실|헤어|네일|마사지|피부|에스테틱|왁싱|바버|화장품|뷰티|이니스프리|아리따움|시코르/, '미용/관리'],
  [/쿠팡\s*프레시|로켓\s*프레시|컬리|이마트|홈플러스|롯데마트|하나로마트|코스트코|트레이더스|노브랜드|롯데슈퍼|GS더프레시|식자재|정육|반찬|청과|(?<!스)마트/, '장보기'],
  [/식당|치킨|피자|김밥|국밥|횟집|고기|배달|맥도날|버거|롯데리아|맘스터치|KFC|케이에프씨|도시락|칼국|국수|소바|우동|라멘|초밥|스시|돈까스|돈가스|냉면|족발|보쌈|곱창|해장국|감자탕|순대|중화|차이나|반점|짬뽕|짜장/, '식비'],
  [/주유|택시|지하철|버스|티머니|코레일|철도|하이패스|주차/, '교통'],
  [/통신|SK텔레콤|SKT|LG유플러스|LGU\+|(^|[^A-Za-z])KT($|[^A-Za-z])|월세|관리비|전기|한국전력|한전|지역난방|도시가스|수도|보험|삼성화재|현대해상|손해|생명/, '고정비'],
  [/백화점|리테일|다이소|쿠팡|11번가|옥션|무신사|번개장터|당근|중고나라|AK ?PLAZA|AK플라자|아울렛/, '쇼핑'],
  [/넷플릭스|NETFLIX|유튜브|YOUTUBE|디즈니|티빙|왓챠|웨이브|멜론|스포티파이|SPOTIFY|구독|OPENAI|CHATGPT|ANTHROPIC|CLAUDE|ICLOUD|GOOGLE ?ONE|애플 ?뮤직/i, '구독'],
  [/CGV|롯데시네마|메가박스|영화|노래방|PC방|서점|교보문고|예스24|게임|구글페이먼트|구글플레이|GOOGLE ?PLAY|HOYOVERSE|STEAM|스팀|닌텐도|NINTENDO|PLAYSTATION/i, '문화/여가'],
];
const stripInst = (memo) => String(memo || '').replace(/ \d+개월 할부$/, '');

// 붙여넣은 글을 문자 한 통씩 나눈다 (카톡에서 복사한 '[이름] [오후 12:31]' 머리글도 경계로 쓴다)
const ALERT_LINE = /^\s*\[알림 \d{4}-\d{2}-\d{2} \d{2}:\d{2}\]\s*$/;   // 안드로이드 앱이 알림 앞에 붙이는 도착 시각 줄
function splitSms(text) {
  const blocks = [];
  let cur = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const startsAlert = ALERT_LINE.test(line) && cur.some((l) => l.trim());
    // 도착 시각 줄("[알림 2026-11-25 12:31]")의 날짜·시각은 문자 본문의 시각으로 보지 않는다 (안 그러면 그 줄만 따로 한 통으로 잘려 '읽지 못한 문자'가 된다)
    const hasBody = cur.some((l) => !ALERT_LINE.test(l) && SMS_WHEN.test(l));
    if (startsAlert || (SMS_START.test(line) && hasBody)) { blocks.push(cur.join('\n')); cur = []; }
    cur.push(line);
  }
  if (cur.length) blocks.push(cur.join('\n'));
  return blocks.filter((b) => b.trim());
}

// 가맹점이 아닌 줄: 카드·승인 안내, 고객명, 승인시각, 금액, 날짜 같은 라벨
const LABEL_LINE = /^(\[?Web발신\]?|●.*|일시불|\d+\s*개월|고객명.*|.*님$|승인시각.*|.*(승인|취소|결제).*|.*(카드|체크|신용).*|.*(잔액|누적|한도).*)$/;
const textLines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
// 외화 금액: 'USD22.22', 'USD 5.46', 'JPY 1,200', 'US$22.22' (원화 금액이 없는 해외 결제 알림)
const FX_AMOUNT = /\b(USD|EUR|JPY|CNY|GBP|HKD|SGD|AUD|CAD|TWD|THB|VND|PHP|CHF|NZD|MYR|IDR)\s?(\d[\d,]*(?:\.\d+)?)|\bUS\$\s?(\d[\d,]*(?:\.\d+)?)/i;
const isMerchantLine = (l) => !/\d[\d,]*\s*원/.test(l) && !FX_AMOUNT.test(l) && !SMS_WHEN.test(l) && !LABEL_LINE.test(l);

// 입출금 문자: 입금/출금 단어가 있고 승인 문자가 아닌 것. 금액은 '50,000원'이거나 '입금 50,000'처럼 단어 뒤의 숫자
const BANK_WORD = /입금|출금/;
const BANK_ONLY = (s) => s.replace(/입출금|출금\s*(?:계좌|가능)|입금\s*계좌/g, '');   // '입출금통장'의 '출금'을 방향으로 읽지 않게
const isBank = (block) => BANK_WORD.test(BANK_ONLY(block)) && !/승인/.test(block);
// 잔액·한도처럼 이번 거래 금액이 아닌 숫자는 건너뛰고 첫 금액을 고른다
function bankAmount(block) {
  for (const m of block.matchAll(/(\d[\d,]*)\s*원/g)) {
    const before = block.slice(Math.max(0, m.index - 10), m.index);
    if (/(잔액|잔고|누적|한도|수수료)\s*:?\s*$/.test(before)) continue;
    return { n: Number(m[1].replace(/,/g, '')), at: m.index };
  }
  const m = BANK_ONLY(block).match(/(?:입금|출금)\s*:?\s*(\d[\d,]*)(?![\d,])/);
  return m ? { n: Number(m[1].replace(/,/g, '')), at: block.indexOf(m[0]) } : null;
}
// 입금인/받는 사람: 날짜·금액·계좌번호·은행 이름이 아닌 줄에서 입금/출금 같은 단어를 뺀 첫 글. 없으면 '입금'/'출금'
const BANK_NAME = /(?:은행|뱅크|통장|계좌|증권)$|^(?:KB|NH|SC|IBK|신한|우리|하나|농협|국민|기업|카카오|토스)(?:은행)?$/i;
function bankParty(block, dir) {
  const clean = (s) => s.replace(/\[[^\]]*\]|\([^)]*\)|입출금|입금|출금|이체|님|[|·:]/g, '').trim();
  const usable = (t) => t.length >= 2 && !BANK_NAME.test(t) && !/^(Web발신|안내|알림)$/.test(t);
  for (const raw of textLines(block)) {
    const line = raw.replace(/(?:잔액|잔고|한도).*$/, '').trim();   // 잔액부터는 버린다 (한 줄에 이어 붙은 형식도 있다)
    if (!line) continue;
    if (/\d[\d,]*\s*원/.test(line)) {   // 한 줄에 다 있으면 금액 뒤의 글('입금 1,500,000원 급여'), 없으면 앞의 글('[출금] 네이버페이충전 20,000원 11/03 09:46')
      const after = clean(line.replace(/^.*?\d[\d,]*\s*원/, '').replace(SMS_WHEN, ''));
      if (usable(after) && !/\d{3,}/.test(after)) return after;
      const before = clean(line.replace(/\d[\d,]*\s*원.*$/, '').replace(SMS_WHEN, ''))
        .replace(/^(?:KB국민|국민|신한|우리|하나|NH농협|농협|기업|IBK|SC제일|카카오뱅크|토스뱅크)(?:은행)?\s+/i, '');
      if (usable(before) && !/\d{3,}/.test(before)) return before;
      continue;
    }
    if (/→|->/.test(line)) {   // '보낸 사람 → 내 통장'(입금) / '내 통장 → 받는 사람'(출금): 상대방 쪽을 쓴다
      const [from, to] = line.split(/\s*(?:→|->)\s*/);
      const side = clean(dir === 'in' ? from : to);
      if (usable(side) && !/\d{3,}/.test(side)) return side;
      continue;
    }
    if (SMS_WHEN.test(line) || /\d{3,}/.test(line)) continue;
    const t = clean(line);
    if (usable(t)) return t;
  }
  return dir === 'in' ? '입금' : '출금';
}

// 문자 한 통 -> { type, cancel, amount, date, time, merchant, inst, bank, review } (결제·입출금 문자가 아니면 null)
function parseSms(block) {
  // 알림으로 받은 글은 맨 앞에 '[알림 2026-11-02 06:12]'(도착 시각) 줄이 붙어 있다
  let posted = null;
  block = block.replace(/^\s*\[알림 (\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})\]\s*$/m, (_, ...g) => {
    posted = g.slice(0, 5).map(Number);
    return '';
  });
  // 결제 즉시 도착하는 앱 알림 형식(글 안에 시각은 없다): '카드 | 가맹점(일시불)' 줄이 있거나 '[토스] 가맹점에서 … 결제하고'로 시작한다.
  // 이런 알림은 도착한 시각을 결제 시각으로 믿고 확인 없이 넣어도 된다
  const instantApp = /^[ \t]*[가-힣A-Za-z]*(?:체크|카드|신용)[가-힣A-Za-z]*[ \t]*\|/m.test(block) || /^\s*\[토스\]\s*.+?에서\s+.*?결제하고/m.test(block);
  // '테스트카드 | 가맹점(일시불)'처럼 카드 이름이 앞에 붙은 줄은 카드 이름을 떼고 가맹점만 남긴다
  block = block.replace(/^[ \t]*[가-힣A-Za-z]*(?:체크|카드|신용)[가-힣A-Za-z]*[ \t]*\|[ \t]*/gm, '');
  const w = block.match(SMS_WHEN);
  const bank = isBank(block);
  // '결제 금액: 13,337원'처럼 이름표가 붙은 금액이 있으면 그것이 결제 금액이다. 첫 금액이 받은 포인트·혜택일 수 있어서 이름표를 먼저 본다
  // (토스 '[토스] 가맹점에서 페이스페이로 결제하고 2,000원 받았어요.' + '- 결제 금액: 13,337원'의 2,000원은 적립 포인트)
  const labeled = bank ? null : block.match(/결제\s*금액\s*:?\s*(\d[\d,]*)\s*원/);
  const a = bank ? null : labeled || block.match(/(\d[\d,]*)\s*원/);
  const ba = bank ? bankAmount(block) : null;
  // 원화 금액이 없는 해외 결제: 외화 금액만 기억하고 원화 금액은 확인 창에서 사용자가 넣는다 (환율을 모르니 짐작하지 않는다)
  const fxm = bank || a ? null : block.match(FX_AMOUNT);
  const fx = fxm ? (fxm[1] ? `${fxm[1].toUpperCase()} ${fxm[2]}` : `USD ${fxm[3]}`) : '';
  if ((!a && !ba && !fx) || (!w && !posted)) return null;
  const cancel = /취소/.test(block);
  if (bank) {
    // 입금취소·정정처럼 방향이 헷갈리는 알림은 읽지 않는다 (잘못 넣는 것보다 낫다)
    if (cancel || /정정|오류/.test(block)) return null;
  } else if (!cancel && !/승인|결제/.test(block)) return null;
  let y, mo, da, hh, mi, rest;
  if (w) {
    [mo, da, hh, mi] = [Number(w[1]), Number(w[2]), Number(w[3]), Number(w[4])];
    // 문자에는 연도가 없어서 올해로 보고, 많이 미래면 작년으로 본다 (1월에 12월 문자를 읽는 경우)
    const now = new Date();
    y = now.getFullYear();
    if (new Date(y, mo - 1, da, hh, mi) - now > 36 * 3600 * 1000) y--;
    rest = block.slice(block.indexOf(w[0]) + w[0].length);
  } else {
    // 글 안에 날짜·시각이 없으면 알림이 도착한 시각을 결제 시각으로 본다. 가맹점은 금액 뒤의 글로 짐작한다
    [y, mo, da, hh, mi] = posted;
    const at = a && !labeled ? a[0] : fxm ? fxm[0] : null;
    rest = at ? block.slice(block.indexOf(at) + at.length).replace(/^\s*(일시불|\d+\s*개월)/, '') : block;
  }
  if (bank) {
    const t = BANK_ONLY(block);
    const out = t.search(/출금/), inn = t.search(/입금/);
    const type = inn >= 0 && (out < 0 || inn < out) ? 'in' : 'out';
    return {
      type, bank: true, cancel: false, amount: ba.n,
      date: `${y}-${pad(mo)}-${pad(da)}`, time: `${pad(hh)}:${pad(mi)}`,
      merchant: bankParty(block, type), inst: 0,
      whenFromText: !!w,
      // 카드대금 출금은 카드 사용 내역과 겹치니 자동으로 넣지 않고 확인을 받는다
      review: type === 'out' && /카드|대금|결제/.test(block),
    };
  }
  // 가맹점: 날짜·시각 뒤(우리카드 형식)에서 먼저 찾고, 없으면 글 전체에서 라벨 줄을 뺀 첫 줄(KB국민 형식: 금액 뒤·날짜 앞)을 쓴다
  // 토스 형식은 '에서' 앞이 가맹점이다
  const tossMerchant = (block.match(/^\s*\[토스\]\s*(.+?)에서\s+.*?결제하고/m) || [])[1];
  const merchant = (tossMerchant || textLines(rest).find(isMerchantLine) || textLines(block).find(isMerchantLine) || '')
    .replace(/（/g, '(').replace(/）/g, ')').replace(/\s*\((?:일시불|\d+\s*개월)\)$/, '');
  const inst = block.match(/(\d+)\s*개월/);
  return {
    type: 'out', cancel, amount: a ? Number(a[1].replace(/,/g, '')) : 0,
    ...(fx ? { fx } : {}),   // 외화 결제: 원화 금액(amount)은 확인 창에서 채운다
    date: `${y}-${pad(mo)}-${pad(da)}`, time: `${pad(hh)}:${pad(mi)}`,
    merchant, inst: inst ? Number(inst[1]) : 0,
    whenFromText: !!w,   // 날짜·시각이 글 안에 있었는지 (알림이 도착한 시각으로 대신한 것이 아닌지)
    timeTrusted: !!w || instantApp,   // 결제 시각을 믿을 수 있는지: 글 안의 시각이거나, 결제 즉시 도착하는 앱 알림 형식
  };
}

// 이름 규칙이 먼저다. 이마트에서 생활용품을 한 번 쇼핑으로 고쳤다고 다음 장보기까지 쇼핑이 되면 안 되기 때문이다.
// 규칙에 없는 가게만 전에 입력한 같은 가맹점의 카테고리를 따르고(옛 이름은 지금 이름으로), 그것도 없으면 기타
function guessCategory(merchant, type = 'out') {
  const m = String(merchant || '').normalize('NFKC');   // 알림엔 'ＫＦＣ', '매점２'처럼 전각 글자가 섞여 와서 규칙에 안 걸린다
  const rule = type === 'in' ? (/급여|월급|상여/.test(m) ? '급여' : null) : (CAT_GUESS.find(([re]) => re.test(m)) || [])[1];
  if (rule) return rule;
  const past = [...items].sort(byNewest).find((i) => i.type === type && stripInst(i.memo) === merchant && merchant);
  if (past) return type === 'out' ? catName(past.category) : past.category;
  return '기타';
}
const smsMemo = (r) => r.merchant + (r.fx ? ` (${r.fx})` : '') + (r.inst ? ` ${r.inst}개월 할부` : '');
const smsKey = (r) => `${r.type === 'in' ? '+' : ''}${r.date} ${r.time} ${r.amount} ${r.merchant}`;
// 같은 결제로 볼 시각 차이(분). 문자와 카드 앱 알림이 같은 결제를 1~2분 다르게 적는 경우가 있다.
// 대신 같은 금액을 2분 안에 두 번 결제하면 한 건으로 합쳐진다.
const SAME_MINUTES = 2;
const minuteOf = (date, time) => Math.round(parseDate(date).getTime() / 60000) + Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const nearMoment = (a, b) => !!(a.time && b.time) && Math.abs(minuteOf(a.date, a.time) - minuteOf(b.date, b.time)) <= SAME_MINUTES;
const normName = (s) => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
// 구독 서비스는 고정지출엔 한글('스포티파이'), 결제 알림엔 영문('Spotify')으로 찍히는 일이 많아 같은 이름으로 본다
const BRANDS = [['넷플릭스', 'netflix'], ['유튜브', 'youtube'], ['디즈니', 'disney'], ['스포티파이', 'spotify'], ['티빙', 'tving'], ['웨이브', 'wavve'],
  ['왓챠', 'watcha'], ['쿠팡', 'coupang'], ['멜론', 'melon'], ['라프텔', 'laftel'], ['애플', 'apple'], ['구글', 'google'], ['챗지피티', 'chatgpt'],
  ['오픈에이아이', 'openai'], ['어도비', 'adobe'], ['마이크로소프트', 'microsoft'], ['노션', 'notion'], ['밀리의서재', 'millie'], ['아마존', 'amazon']];
const brandOf = (n) => (BRANDS.find((b) => n.includes(b[0]) || n.includes(b[1])) || [])[1];
const sameName = (a, b) => {
  a = normName(a); b = normName(b);
  if (a.length < 2 || b.length < 2) return false;
  return a.includes(b) || b.includes(a) || (!!brandOf(a) && brandOf(a) === brandOf(b));
};
const dayGap = (a, b) => Math.abs(Math.round((parseDate(a) - parseDate(b)) / 86400000));
// ---- 고정지출과 결제 알림 합치기 ----
// 고정지출의 이름('보험비')과 알림에 찍히는 이름('삼성화재')은 보통 다르다. 그래서 고정지출마다 알림 이름(alias)을 둔다.
// 직접 적거나, 날짜·금액이 정확히 맞아 한 번 합쳐질 때 배운다.
const ALIAS_DAYS = 5;   // 알림 이름이 맞으면 주말·공휴일로 며칠 밀린 출금도 같은 결제로 본다 (설·추석 연휴는 4~5일 밀린다)
const fixedOf = (id) => settings.fixed.find((f) => f.id === id);
// 고정지출 f의 내역(이름 name, 날짜 date, 금액 amount)과 결제 x(날짜·금액, 가게 이름 xName)가 같은 결제인지.
// 'exact': 같은 금액 + 같은 날(이름이 닮으면 하루 차이까지). 우연히 같은 금액의 다른 결제를 합치지 않으려고 하루 차이는 이름을 본다
// 'alias': 알림 이름이 맞고 3일 이내. 통신비·공과금처럼 금액이 달마다 바뀌어도 같은 결제다
function fixedPair(f, name, date, amount, x, xName) {
  if (x.amount === amount && (x.date === date || (dayGap(x.date, date) <= 1 && sameName(xName, name)))) return 'exact';
  // 알림 이름을 모르면 고정지출 이름으로 본다 (넷플릭스 ↔ NETFLIX.COM처럼 이름이 닮으면 밀린 결제도 알아본다)
  if (f && sameName(f.alias || f.name, xName) && dayGap(x.date, date) <= ALIAS_DAYS) return 'alias';
  return null;
}
// 후보 중 정확히 맞는 것 > 이름이 맞고 금액도 같은 것 > 이름만 맞는 것 (같은 보험사에 보험이 둘이어도 금액으로 가린다)
function bestPair(list, pair, amount) {
  return list.find((i) => pair(i) === 'exact') || list.find((i) => pair(i) === 'alias' && i.amount === amount) ||
    list.find((i) => pair(i) === 'alias') || null;
}
// 알림 r과 같은 결제인, 고정지출이 넣은 내역 (시각과 알림 표시가 없다)
function fixedItemFor(r) {
  const pair = (i) => fixedPair(fixedOf(i.fixedId), i.memo, i.date, i.amount, r, r.merchant);
  return bestPair(items.filter((i) => i.fixedId && !i.smsKey && i.type === (r.type || 'out')), pair, r.amount);
}
// 고정지출 f(그달 날짜 date)와 같은 결제인, 알림으로 먼저 들어온 내역 (claimed: 이번에 이미 다른 고정지출과 합친 것)
function smsItemForFixed(f, date, claimed) {
  const pair = (i) => fixedPair(f, f.name, date, f.amount, i, stripInst(i.memo));
  return bestPair(items.filter((i) => !i.fixedId && i.smsKey && i.type === 'out' && !claimed.has(i)), pair, f.amount);
}
// 결제대행 이름('네이버페이')도 배운다. 알림 이름으로 묻지 않고 합치는 건 금액이 같을 때뿐이라, 같은 이름의 다른 결제는 확인을 거친다
const learnAlias = (f, name) => { if (f && !f.alias && normName(name).length >= 2) f.alias = String(name).slice(0, 60); };
// 결제 이름 x가 고정지출 f(내역 이름 name)의 알림 이름이나 고정지출 이름과 맞는지
const fixedNameMatch = (f, name, x) => !!((f && f.alias && sameName(f.alias, x)) || sameName(name, x));
// 금액이 같고 이름도 맞는 짝만 묻지 않고 합친다. 나머지는 사용자에게 묻는다:
// 금액이 다르면 바뀐 금액일 수도 같은 이름의 다른 결제일 수도 있고, 이름을 처음 보면 구독일에 우연히 같은 금액인 다른 결제(커피 9,900원)일 수도 있다
const askFixed = (r, d) => !!(d && d.fixedId && !d.smsKey && !(d.amount === r.amount && fixedNameMatch(fixedOf(d.fixedId), d.memo, r.merchant)));
// 고정지출이 먼저 넣은 내역에 실제 결제 알림을 합친다: 실제 날짜·시각·금액으로 맞추고, 알림 표시를 달아 같은 알림이 다시 걸러지게 하고,
// 알림 이름을 고정지출에 기억해 둔다 (부른 쪽에서 save(), saveSettings())
function mergeFixedSms(d, r) {
  // 금액이 다른데 합친다는 건 사용자가 확인한 것(묻지 않고 합치는 건 금액이 같을 때뿐)이니, 값이 오른 구독처럼 다음 달부터 새 금액을 쓴다
  const f = fixedOf(d.fixedId);
  if (f && d.amount !== r.amount) f.amount = r.amount;
  d.date = r.date; d.time = d.time || r.time; d.smsKey = smsKey(r); d.amount = r.amount;
  learnAlias(fixedOf(d.fixedId), r.merchant);
}
// 이미 가계부에 있는 같은 결제 (없으면 null)
const dupOf = (r) => items.find((i) => i.smsKey === smsKey(r) ||
  (i.type === (r.type || 'out') && i.amount === r.amount && nearMoment(i, r))) || fixedItemFor(r);
const isDup = (r) => !!dupOf(r);
// 10원 이하 입금: 계좌 인증·소액 확인용이라 가계부에 의미가 없다 (예금 이자처럼 그보다 큰 것은 그대로 수입)
const tinyIn = (r) => r.type === 'in' && !r.cancel && r.amount <= 10;
// 알림에서 만든 내역의 모양: 입출금은 계좌이체(수입이면 수입), 카드 결제는 카드 지출
const smsItem = (r, id) => ({
  id, type: r.type || 'out', amount: r.amount, category: r.category, pay: r.bank ? 'transfer' : 'card',
  date: r.date, time: r.time, memo: smsMemo(r), smsKey: smsKey(r),
});

let smsRows = [], smsSkipped = 0;
// 읽은 결과를 상태별로 분류한다: new(새 결제) / dup(이미 있음) / fixed(금액이 다른 고정지출과 합칠지 물음) / offset(승인과 취소가 서로 상쇄)
// / remove(취소 -> 이미 입력한 내역 삭제) / missing(취소인데 원래 결제가 없음)
function analyzeSms(text) {
  const parsed = splitSms(text).map(parseSms);
  smsRows = parsed.filter(Boolean).map((p) => ({ ...p, status: 'new', include: true, category: '' }));
  smsSkipped = parsed.length - smsRows.length;
  const when = (r) => `${r.date} ${r.time}`;
  const used = new Set();
  for (const c of smsRows.filter((r) => r.cancel)) {
    // 이미 가계부에 들어간 결제가 다시 온 알림(isDup)은 짝으로 삼지 않는다. 그래야 취소가 가계부의 그 결제를 지운다
    const mate = smsRows.find((r) => !r.cancel && !r.bank && !used.has(r) && r.amount === c.amount &&
      r.merchant === c.merchant && when(r) <= when(c) && !isDup(r));
    if (mate) { used.add(mate); mate.status = c.status = 'offset'; mate.include = c.include = false; continue; }
    const target = [...items].sort(byNewest).find((i) => i.type === 'out' && i.amount === c.amount &&
      (!c.merchant || stripInst(i.memo) === c.merchant) && i.date <= c.date);
    if (target) { c.status = 'remove'; c.target = target; }
    else { c.status = 'missing'; c.include = false; }
  }
  const seen = [];   // 같은 알림이 두 번 온 경우(갱신, 문자+카드 앱 알림)를 한 건만 반영하려고
  for (const r of smsRows) {
    if (r.status !== 'new') continue;
    r.category = guessCategory(r.merchant, r.type);
    if (r.fx) {   // 외화 결제: 원화 금액을 넣어야 반영된다. 이미 넣은 같은 결제(같은 외화 금액, 비슷한 시각)면 '이미 있어요'
      const had = items.find((i) => i.type === 'out' && (i.memo || '').includes(`(${r.fx})`) && i.time && Math.abs(minuteOf(i.date, i.time) - minuteOf(r.date, r.time)) <= SAME_MINUTES);
      if (had) { r.status = 'dup'; r.dupOf = had; }
      r.include = false;
      seen.push(r);
      continue;
    }
    const dup = dupOf(r);
    if (dup) { r.status = askFixed(r, dup) ? 'fixed' : 'dup'; r.include = false; r.dupOf = dup; }
    else if (tinyIn(r)) r.include = false;   // 계좌 인증용 1원 같은 입금은 기본으로 넣지 않는다 (체크하면 넣는다)
    else if (seen.some((s) => s.type === r.type && s.amount === r.amount && (smsKey(s) === smsKey(r) || nearMoment(s, r)))) {
      r.status = 'again'; r.include = false;
    }
    seen.push(r);
  }
  smsRows.sort((a, b) => when(a).localeCompare(when(b)));
}
