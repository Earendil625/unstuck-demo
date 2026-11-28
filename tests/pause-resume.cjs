// Run with Node.js, jsdom and @sinonjs/fake-timers. No model/network calls.
// This exercises the actual inline app and its DOM events, not a copied timer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const FakeTimers = require('@sinonjs/fake-timers');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const originTime = Date.parse('2026-11-28T08:00:00Z');

function app(t, saved = {}) {
  const dom = new JSDOM(html, {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  const w = dom.window;
  const errors = [];
  w.addEventListener('error', e => errors.push(e.error));
  w.matchMedia = () => ({ matches: true });
  w.confirm = () => true;
  Object.entries(saved).forEach(([k, v]) => w.localStorage.setItem(k, v));
  const clock = FakeTimers.withGlobal(w).install({
    now: originTime,
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
      'requestAnimationFrame', 'cancelAnimationFrame', 'performance']
  });
  let requests = 0;
  w.fetch = async url => {
    if(url === '/api/config') return { ok: true, json: async () => ({ hasKey: false }) };
    requests++;
    return { ok: true, headers: { get: () => null }, json: async () => ({
      choices: [{ message: { content: JSON.stringify({ steps: [
        { t: '写一句实验目的', out: '一句目的', sec: 60 },
        { t: '写下实验公式', out: '一个公式', sec: 90 },
        { t: '写一句结论', out: '一句结论', sec: 60 }
      ] }) } }]
    }) };
  };
  w.eval(script);
  const el = selector => w.document.querySelector(selector);
  const click = selector => {
    const node = el(selector);
    assert.ok(node, `Missing control ${selector}`);
    assert.ok(!node.disabled, `Disabled control ${selector}`);
    node.click();
  };
  const input = (selector, value) => {
    el(selector).value = value;
    el(selector).dispatchEvent(new w.Event('input', { bubbles: true }));
  };
  const snapshot = () => Object.fromEntries(Object.keys(w.localStorage).map(k => [k, w.localStorage.getItem(k)]));
  const sessions = () => JSON.parse(w.localStorage.getItem('uc_sessions_v1') || '[]');
  const active = () => sessions().find(s => s.id === w.localStorage.getItem('uc_active_v1'));
  const begin = async (task = '物理实验报告', material = '') => {
    input('#taskInput', task);
    input('#matInput', material);
    click('#startBtn');
    await clock.tickAsync(1600);
    assert.equal(el('#thinking').hidden, true);
    assert.equal(w.document.querySelectorAll('.act').length, 3);
  };
  t.after(() => {
    clock.uninstall();
    w.close();
    assert.deepEqual(errors, [], 'No uncaught app errors');
  });
  return { w, clock, el, click, input, snapshot, sessions, active, begin, requests: () => requests };
}

test('pause freezes a step; repeated resumes exclude every break, including fractions', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(5400);
  a.click('#pauseBtn');
  const start = a.active().actions[0].startedAt;
  assert.equal(a.active().elapsedMs, 5400);
  assert.equal(a.el('#clock').textContent, '00:05');
  assert.equal(a.el('#pauseBtn').textContent, '继续任务');
  assert.ok(a.el('#doneBtn').disabled);
  assert.ok(a.el('#stuckBtn').disabled);
  assert.ok(a.el('#rebuild').disabled);
  await a.clock.tickAsync(60000);
  assert.equal(a.el('#clock').textContent, '00:05');
  a.click('#pauseBtn');
  await a.clock.tickAsync(3600);
  a.click('#pauseBtn');
  assert.equal(a.active().elapsedMs, 9000);
  await a.clock.tickAsync(30000);
  a.click('#pauseBtn');
  await a.clock.tickAsync(2000);
  a.click('#doneBtn');
  await a.clock.tickAsync(250);
  const s = a.active();
  assert.equal(s.actions[0].duration, 11);
  assert.equal(s.actions[0].startedAt, start);
  assert.equal(s.actions[0].finishedAt - start, 101000);
  assert.equal(s.blocks[0].elapsed, 11);
  assert.equal(s.done, 1);
  assert.match(a.el('#blocks').textContent, /00:11/);
});

test('pause preserves completed outputs, materials, edited steps and current position', async t => {
  const a = app(t);
  await a.begin('实验报告', '一、实验目的\n二、实验原理\n三、实验结论');
  a.click('.act.now .go');
  await a.clock.tickAsync(2000);
  a.click('#doneBtn');
  a.click('[data-act="edit"]');
  a.el('.act.now .txt').textContent = '我自己修改的公式步骤';
  a.el('.act.now .txt').dispatchEvent(new a.w.Event('blur'));
  a.click('.act.now .go');
  await a.clock.tickAsync(3200);
  const record = a.el('#slots').innerHTML;
  a.click('#pauseBtn');
  const before = a.active();
  await a.clock.tickAsync(10000);
  assert.equal(a.el('#slots').innerHTML, record);
  assert.equal(before.cursor, 1);
  assert.equal(before.done, 1);
  assert.equal(before.actions[1].t, '我自己修改的公式步骤');
  a.click('#newTaskBtn');
  a.input('#taskInput', '另一件事');
  a.click(`[data-id="${before.id}"] .sess-open`);
  assert.equal(a.el('#slots').innerHTML, record);
  assert.equal(a.el('#clock').textContent, '00:03');
  const restored = a.active();
  for(const key of ['actions', 'blocks', 'material', 'outline', 'cursor', 'slotCursor', 'done']) {
    assert.deepEqual(restored[key], before[key], `Preserved ${key}`);
  }
});

test('paused task survives a reload and resumes without counting time away', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(4800);
  a.click('#pauseBtn');
  const before = a.active();
  const b = app(t, a.snapshot());
  assert.equal(b.el('#pauseBtn').textContent, '继续任务');
  await b.clock.tickAsync(120000);
  assert.equal(b.el('#clock').textContent, '00:04');
  b.click('#pauseBtn');
  await b.clock.tickAsync(2200);
  b.click('#doneBtn');
  await b.clock.tickAsync(250);
  assert.equal(b.active().actions[0].duration, 7);
  assert.equal(b.active().actions[0].startedAt, before.actions[0].startedAt);
});

test('reload while running becomes paused and preserves unsaved partial seconds', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(2450);
  a.w.dispatchEvent(new a.w.Event('beforeunload'));
  const b = app(t, a.snapshot());
  assert.equal(b.el('#pauseBtn').textContent, '继续任务');
  await b.clock.tickAsync(30000);
  b.click('#pauseBtn');
  await b.clock.tickAsync(550);
  b.click('#doneBtn');
  await b.clock.tickAsync(250);
  assert.equal(b.active().actions[0].duration, 3);
});

test('pausing one task does not stop another background task', async t => {
  const a = app(t);
  await a.begin('任务 A');
  a.click('.act.now .go');
  await a.clock.tickAsync(2000);
  a.click('#newTaskBtn');
  const idA = a.sessions().find(s => s.task === '任务 A').id;
  await a.begin('任务 B');
  a.click('.act.now .go');
  await a.clock.tickAsync(1000);
  a.click('#pauseBtn');
  const idB = a.active().id;
  const elapsedA = a.sessions().find(s => s.id === idA).elapsedMs;
  await a.clock.tickAsync(8000);
  a.click(`[data-id="${idA}"] .sess-open`);
  assert.equal(a.active().elapsedMs, elapsedA + 8000);
  assert.equal(a.el('#pauseBtn').textContent, '暂停任务');
  a.click(`[data-id="${idB}"] .sess-open`);
  assert.equal(a.el('#pauseBtn').textContent, '继续任务');
  assert.equal(a.el('#clock').textContent, '00:01');
});

test('language changes on the first paused step keep content and do not call the model', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(2000);
  a.click('#pauseBtn');
  const before = a.active();
  const requests = a.requests();
  a.click('[data-lang="en"]');
  await a.clock.tickAsync(5000);
  assert.equal(a.el('#pauseBtn').textContent, 'Resume task');
  assert.match(a.el('#timerStatus').textContent, /Paused/);
  assert.equal(a.requests(), requests);
  assert.deepEqual(a.active().actions, before.actions);
  assert.equal(a.el('#clock').textContent, '00:02');
  a.click('[data-lang="zh"]');
  assert.equal(a.el('#pauseBtn').textContent, '继续任务');
});

test('Stuck restarts its display while total work time retains earlier active intervals', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(3000);
  a.click('#pauseBtn');
  await a.clock.tickAsync(10000);
  a.click('#pauseBtn');
  await a.clock.tickAsync(2000);
  a.click('#stuckBtn');
  assert.equal(a.el('#clock').textContent, '00:00');
  await a.clock.tickAsync(4000);
  a.click('#pauseBtn');
  await a.clock.tickAsync(10000);
  a.click('#pauseBtn');
  await a.clock.tickAsync(1000);
  a.click('#doneBtn');
  await a.clock.tickAsync(250);
  assert.equal(a.active().actions[0].duration, 10);
});

test('completed task sums active time across all steps', async t => {
  const a = app(t);
  await a.begin();
  for(let i = 0; i < 3; i++) {
    a.click('.act.now .go');
    await a.clock.tickAsync(2000);
    a.click('#pauseBtn');
    await a.clock.tickAsync(10000);
    a.click('#pauseBtn');
    await a.clock.tickAsync(1000);
    a.click('#doneBtn');
    await a.clock.tickAsync(250);
  }
  assert.match(a.el('#doneStrip').textContent, /00:09/);
  assert.equal(a.active().done, 3);
  assert.equal(a.active().paused, false);
  assert.ok(!a.el('#live').classList.contains('on'));
});

test('older saved tasks resume from saved elapsed time without counting offline time', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(4000);
  a.w.dispatchEvent(new a.w.Event('beforeunload'));
  const saved = a.snapshot();
  const sessions = JSON.parse(saved.uc_sessions_v1);
  delete sessions[0].paused;
  delete sessions[0].elapsedMs;
  delete sessions[0].actions[0].activeMs;
  saved.uc_sessions_v1 = JSON.stringify(sessions);
  const b = app(t, saved);
  assert.equal(b.el('#pauseBtn').textContent, '继续任务');
  await b.clock.tickAsync(3600000);
  b.click('#pauseBtn');
  await b.clock.tickAsync(2000);
  b.click('#doneBtn');
  await b.clock.tickAsync(250);
  assert.equal(b.active().actions[0].duration, 6);
});

test('pause cancels pending auto-demo completion, even after immediately resuming', async t => {
  const a = app(t);
  a.click('#autoBtn');
  await a.clock.tickAsync(2300);
  a.click('#pauseBtn');
  const before = a.active();
  a.click('#pauseBtn');
  await a.clock.tickAsync(10000);
  a.click('#pauseBtn');
  assert.equal(a.active().done, 0);
  assert.equal(a.active().cursor, before.cursor);
  assert.equal(a.active().actions[0].startedAt, before.actions[0].startedAt);
});

test('restart clears only the selected paused task and permits starting again', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(2000);
  a.click('#pauseBtn');
  a.click('#resetBtn');
  await a.clock.tickAsync(250);
  assert.equal(a.active().paused, false);
  assert.equal(a.active().actions.length, 0);
  await a.begin('新的任务');
  a.click('.act.now .go');
  await a.clock.tickAsync(1000);
  a.click('#doneBtn');
  await a.clock.tickAsync(250);
  assert.equal(a.active().actions[0].duration, 1);
});
