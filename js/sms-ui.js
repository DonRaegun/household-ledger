// 문자 입력 창
const SMS_TAG = { new: '새 내역', dup: '이미 있어요', fixed: '고정지출 확인', again: '같은 알림', offset: '상쇄', remove: '기존 내역 삭제', missing: '원결제 없음' };
function renderSms() {
  const box = $('sms-result');
  box.innerHTML = '';
  const text = $('sms-text').value.trim();
  $('sms-sum').textContent = smsRows.length
    ? `결제·입출금 문자 ${smsRows.length}건을 읽었어요.${smsSkipped ? ` (읽지 못한 ${smsSkipped}건)` : ''}`
    : text ? '결제·입출금 문자를 찾지 못했어요. 금액(○○원)과 날짜·시각(10/10 20:15)이 들어 있는 승인·입금·출금 문자를 붙여넣어 주세요.' : '';
  smsRows.forEach((r) => {
    const el = document.createElement('div');
    el.className = 'sms-row' + (r.include || r.status === 'fixed' ? '' : ' off');   // 고정지출 확인 줄은 물어보는 중이라 흐리게 하지 않는다
    const top = document.createElement('label');
    top.className = 'sms-top';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = r.include; cb.disabled = r.status === 'offset' || r.status === 'missing';
    cb.onchange = () => {
      if (r.fx && !r.amount && cb.checked) { cb.checked = false; el.querySelector('.sms-krw input').focus(); return; }   // 외화 결제는 원화 금액부터
      r.include = cb.checked; renderSms();
    };
    const when = document.createElement('span');
    when.className = 'when';
    when.textContent = `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8))} ${r.time}`;
    const tag = document.createElement('span');
    tag.className = `chip st-${r.status}`;
    tag.textContent = SMS_TAG[r.status];
    const amt = document.createElement('b');
    const plus = r.cancel || r.type === 'in';   // 취소와 입금은 돈이 들어오는 쪽
    amt.className = plus ? 'in' : 'out';
    const showAmt = () => { amt.textContent = r.fx ? `-${r.fx}${r.amount ? ` · ${won(r.amount)}` : ''}` : (plus ? '+' : '-') + won(r.amount); };
    showAmt();
    top.append(cb, when, tag, amt);
    el.appendChild(top);
    if (r.fx && r.status === 'new') {   // 외화 결제: 환율을 모르니 카드 앱·명세서의 원화 금액을 넣게 한다. 넣으면 체크된다
      const box = document.createElement('div');
      box.className = 'sms-krw';
      box.innerHTML = '<p class="sms-target"></p><div class="money"><input type="text" inputmode="numeric" placeholder="원화 금액" aria-label="원화 금액"><span class="unit" aria-hidden="true">원</span></div>';
      box.querySelector('p').textContent = `${r.fx} 해외 결제예요. 카드 앱이나 명세서에 나온 원화 금액을 넣으면 반영돼요.`;
      const inp = box.querySelector('input');
      if (r.amount) inp.value = r.amount.toLocaleString('ko-KR');
      inp.oninput = () => {
        r.amount = Number(inp.value.replace(/\D/g, '')) || 0;
        inp.value = r.amount ? r.amount.toLocaleString('ko-KR') : '';
        r.include = r.amount > 0; cb.checked = r.include;
        el.classList.toggle('off', !r.include);
        showAmt(); syncSmsAdd();
      };
      el.appendChild(box);
    }
    if (r.status === 'fixed') {   // 체크하지 않으면 고정지출과 합치고, 체크하면 따로 넣는다
      const d = r.dupOf, q = document.createElement('div');
      q.className = 'sms-target warn';
      q.textContent = r.include ? `고정지출 '${d.memo}'와 다른 결제로 따로 넣어요.`
        : `고정지출 '${d.memo}' ${won(d.amount)}과 합쳐요(${d.amount !== r.amount ? '금액이 달라요' : '처음 보는 이름이에요'}). 다른 결제면 체크하세요.`;
      el.appendChild(q);
    }
    if ((r.status === 'dup' || r.status === 'again') && !r.include) {
      // 이미 있는 결제: 가계부의 어느 내역과 같은지 보여 준다 (알림의 가맹점과 직접 적은 메모가 달라서 알아보기 어렵다)
      const d = r.dupOf, q = document.createElement('div');
      q.className = 'sms-target';
      const when = d ? `${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8))}${d.time ? ' ' + d.time : ''}` : '';
      q.textContent = r.status === 'again' ? '위에 같은 알림이 있어서 한 번만 넣어요.'
        : d && d.fixedId && !d.smsKey ? `고정지출 '${d.memo}'(${when})과 같은 결제라 합쳐요.`
        : d ? `가계부의 '${stripInst(d.memo) || d.category}' ${when} ${won(d.amount)}과 같은 결제예요. 따로 넣으려면 체크하세요.` : '';
      if (q.textContent) el.appendChild(q);
    }
    if (r.status === 'new' || r.status === 'dup' || r.status === 'fixed' || r.status === 'again') {
      const edit = document.createElement('div');
      edit.className = 'sms-edit';
      const name = document.createElement('input');
      name.type = 'text'; name.value = r.merchant; name.placeholder = '가맹점'; name.setAttribute('aria-label', '가맹점');
      name.oninput = () => { r.merchant = name.value.trim(); };
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', '카테고리');
      sel.innerHTML = CATEGORIES[r.type === 'in' ? 'in' : 'out'].map((c) => `<option>${c}</option>`).join('');
      sel.value = r.category;
      sel.onchange = () => { r.category = sel.value; };
      // 넣지 않는 줄(이미 있음·같은 알림)은 고칠 일이 없으니 읽기만. 체크해서 따로 넣을 때 고칠 수 있다
      if ((r.status === 'dup' || r.status === 'again') && !r.include) { name.readOnly = true; sel.disabled = true; }
      edit.append(name, sel);
      el.appendChild(edit);
    } else {
      const nm = document.createElement('div');
      nm.className = 'sms-name';
      nm.textContent = r.merchant;
      el.appendChild(nm);
      if (r.status === 'remove' && r.target) {
        // 어떤 내역이 지워지는지 보여 준다. 가맹점을 못 읽어서 금액만으로 찾았다면 틀릴 수 있으니 확인하라고 알린다
        const t = r.target;
        const del = document.createElement('div');
        del.className = 'sms-target';
        del.textContent = `지울 내역: ${Number(t.date.slice(5, 7))}/${Number(t.date.slice(8))}${t.time ? ' ' + t.time : ''} ${stripInst(t.memo) || t.category} -${won(t.amount)}`;
        el.appendChild(del);
        if (!r.merchant) {
          const warn = document.createElement('div');
          warn.className = 'sms-target warn';
          warn.textContent = '가맹점을 읽지 못해 금액이 같은 가장 최근 내역을 골랐어요. 맞는지 확인하세요.';
          el.appendChild(warn);
        }
      }
    }
    box.appendChild(el);
  });
  syncSmsAdd();
}
function syncSmsAdd() {
  const n = smsRows.filter((r) => r.include || r.status === 'fixed').length;   // 고정지출 확인 줄은 체크를 안 해도 합치기로 반영된다
  $('sms-add').textContent = n ? `${n}건 반영` : '반영';
  $('sms-add').disabled = !n;
}

let smsFromPending = false;   // 안드로이드 앱이 모아 둔 알림을 보고 있는 중이면 true (반영하면 대기 목록을 비운다)
function openSms(text, fromPending = false) {
  smsFromPending = fromPending;
  $('sms-text').value = text || '';
  analyzeSms($('sms-text').value);
  renderSms();
  if (!$('sdlg').open) $('sdlg').showModal();
  // 읽을 글이 이미 있으면(모아 둔 알림, 공유) 입력할 일이 없으니 키보드가 올라와 목록을 가리지 않게 한다
  if ($('sms-text').value.trim()) $('sms-text').blur();
}
$('sms-open').onclick = () => { $('dlg').close(); openSms(''); };   // 내역 추가 창 안의 '문자로 입력'
$('sms-close').onclick = () => $('sdlg').close();
$('sms-clear').onclick = () => openSms('');
$('sms-text').addEventListener('input', () => { analyzeSms($('sms-text').value); renderSms(); });
$('sms-paste').onclick = async () => {
  try {
    $('sms-text').value = await navigator.clipboard.readText();
    analyzeSms($('sms-text').value); renderSms();
  } catch {
    notify('클립보드를 읽을 수 없어요. 위 입력칸을 길게 눌러서 직접 붙여넣어 주세요.');
  }
};
$('sms-add').onclick = () => {
  const addedIds = [];
  let removed = 0, lastDate = '';
  smsRows.forEach((r, n) => {
    if (!r.include) {   // 고정지출이 먼저 넣은 내역과 같은 결제면 실제 결제로 맞춘다
      if ((r.status === 'dup' || r.status === 'fixed') && r.dupOf && r.dupOf.fixedId && !r.dupOf.smsKey) mergeFixedSms(r.dupOf, r);
      return;
    }
    if (r.status === 'remove') { items = items.filter((i) => i !== r.target); removed++; return; }
    if (!(r.amount > 0)) return;   // 원화 금액을 넣지 않은 외화 결제는 넣지 않는다
    const id = Date.now() + n;
    addedIds.push(id);
    items.push(smsItem(r, id));
    lastDate = r.date;
  });
  save(); saveSettings();
  if (lastDate) { const d = parseDate(lastDate); cur = new Date(d.getFullYear(), d.getMonth(), 1); }
  // 추가한 것은 토스트로 알리고(삭제가 없었다면 되돌릴 수 있다), 취소로 지운 것은 문구에만 적는다
  if (addedIds.length) {
    showToast('sms', addedIds, {
      title: (n) => `문자에서 ${n}건을 추가했어요`,
      detail: removed ? `${describeItems(addedIds)} · 취소 ${removed}건 삭제` : '',
      undo: !removed,
    });
  } else if (removed) {
    showToast('sms', [], { title: () => `취소된 ${removed}건을 가계부에서 삭제했어요`, detail: ' ' });
  }
  tab = 'list';
  if (smsFromPending) { pending = []; savePending(); smsFromPending = false; }
  $('sdlg').close();
  render();
};
