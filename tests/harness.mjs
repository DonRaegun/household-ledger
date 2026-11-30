// 브라우저 없이 화면 없는 코드(core, holidays, sms)만 불러와서 시험한다.
// 같은 전역 범위를 쓰는 스크립트라 vm 안에서 차례로 실행하면 앱과 똑같이 이어진다.
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 문자에는 연도가 없어서 '지금'에 따라 결과가 달라지므로 시계를 고정한다
export const NOW = new Date(2026, 10, 3, 12, 0, 0);   // 2026-11-03 12:00
class FixedDate extends Date {
  constructor(...args) { if (args.length) super(...args); else super(NOW.getTime()); }
  static now() { return NOW.getTime(); }
}

export function loadApp(items = []) {
  const ctx = vm.createContext({ console, Date: FixedDate, items, settings: { fixed: [] } });   // settings: 고정지출 합치기가 쓴다
  for (const f of ['core', 'holidays', 'sms']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'js', `${f}.js`), 'utf8'), ctx, { filename: `js/${f}.js` });
  }
  const run = (code) => vm.runInContext(code, ctx);
  return { ctx, run, setItems: (list) => { ctx.items = list; }, setFixed: (fixed) => { ctx.settings = { fixed }; } };
}

// 고정지출 코드(fixed.js)까지 불러온다. 여러 달을 흘려 보는 시험용이라 시계를 setNow로 옮길 수 있고, 화면 함수는 비워 둔다
export function loadWithFixed(fixed) {
  let now = NOW.getTime();
  class MovingDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(now); }
    static now() { return now; }
  }
  const el = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : el), apply: () => el, set: () => true });
  const ctx = vm.createContext({
    console, Date: MovingDate, items: [], settings: { fixed, applied: {} },
    save() {}, saveSettings() {}, showToast() {}, notify() {}, render() {},
    document: { getElementById: () => el, querySelector: () => el, querySelectorAll: () => [] },
  });
  for (const f of ['core', 'holidays', 'sms', 'fixed']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'js', `${f}.js`), 'utf8'), ctx, { filename: `js/${f}.js` });
  }
  return { ctx, run: (code) => vm.runInContext(code, ctx), setNow: (d) => { now = d.getTime(); } };
}

// 저장소 코드(store.js)를 가짜 localStorage와 함께 불러온다. 저장된 값은 store에 문자열로 담긴다 (불러오기·백업 복원 시험용)
export function loadStore(store = {}) {
  const localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const ctx = vm.createContext({ console, Date: FixedDate, localStorage });
  for (const f of ['core', 'store']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'js', `${f}.js`), 'utf8'), ctx, { filename: `js/${f}.js` });
  }
  return { ctx, store, run: (code) => vm.runInContext(code, ctx) };
}
