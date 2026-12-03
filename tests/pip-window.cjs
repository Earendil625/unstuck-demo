/**
 * 悬浮窗（Document Picture-in-Picture）回归测试。
 *
 * 浏览器里真正弹窗需要用户手势，无头环境开不出来，
 * 所以这里用「假窗口」替换 documentPictureInPicture：
 * 把小窗当成另一个 document，验证同步、按钮显隐和主页面联动是否成立。
 *
 *   npm install --no-save --package-lock=false jsdom@26 @sinonjs/fake-timers@13
 *   node --test tests/pip-window.cjs
 */
const { test, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const HTML = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const SCRIPT = [...HTML.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)]
  .map((m) => m[1])
  .sort((a, b) => b.length - a.length)[0];
const BARE = HTML.replace(/<script(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/g, "");

const STEPS = [
  { t: "打开实验指导书", out: "指导书摊在第 3 页", sec: 60 },
  { t: "抄第一行数据", out: "表格第 1 行有数", sec: 60 },
];

const OPEN = [];

after(() => {
  // jsdom 里还挂着 setInterval，不收尾进程不退出
  OPEN.forEach((w) => { try { w.close(); } catch (e) {} });
});

function boot(opts = {}) {
  const dom = new JSDOM(BARE, { runScripts: "outside-only", url: "http://localhost/" });
  const w = dom.window;
  OPEN.push(w);
  const errors = [];
  w.addEventListener("error", (e) => errors.push(e.message || String(e)));

  w.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
  w.cancelAnimationFrame = (id) => clearTimeout(id);
  w.matchMedia = (q) => ({
    matches: false, media: q,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  });
  for (const dialog of w.document.querySelectorAll("dialog")) {
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
  }
  w.fetch = async (u) =>
    String(u) === "/api/config"
      ? { ok: true, json: async () => ({ hasKey: true }) }
      : { ok: true, headers: { get: () => null },
          json: async () => ({ choices: [{ message: { content: JSON.stringify({ steps: STEPS }) } }] }) };

  // 假的小窗：真 PiP 在无头环境里拿不到窗口
  const sub = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://localhost/" });
  const fakeWin = { document: sub.window.document, closed: false, focus() {}, addEventListener() {} };
  if (opts.noPip) {
    // 模拟 Safari / 手机 / iframe：根本没有画中画 API，只能走 window.open
    delete w.documentPictureInPicture;
    const popupDoc = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://localhost/" }).window.document;
    w.__popupDoc = popupDoc;
    w.__openCalls = [];
    w.open = function (url, name, features) {
      w.__openCalls.push({ url, name, features });
      return { document: popupDoc, closed: false, focus() {}, addEventListener() {} };
    };
    w.__fakeWin = { document: popupDoc, closed: false };
  } else {
    w.documentPictureInPicture = { requestWindow: async () => fakeWin };
  }

  w.eval(SCRIPT.replace(/\}\)\(\);\s*$/, "window.__st = state;\n})();"));
  return { w, d: fakeWin.document, errors, $: (s) => w.document.querySelector(s) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shown = (d, id) => {
  const el = d.getElementById(id);
  return !!el && !el.hidden;
};

async function ready() {
  const env = boot();
  env.$("#taskInput").value = "给阳台的花盆换个位置";
  env.$("#taskInput").dispatchEvent(new env.w.Event("input", { bubbles: true }));
  env.$("#startBtn").click();
  env.$("#granConfirm").click();
  await sleep(2600);
  env.$("#pipBtn").click();
  await sleep(60);
  return env;
}

test("顶栏有悬浮窗按钮，点开能建出小窗骨架", async () => {
  const { $, d } = boot();
  assert.ok($("#pipBtn"), "缺少 #pipBtn");
  assert.equal($("#pipBtn").textContent, "悬浮窗");
  $("#pipBtn").click();
  await sleep(60);
  for (const id of ["pipTask", "pipStep", "pipClock", "pipStart", "pipDone", "pipPause", "pipStuck"]) {
    assert.ok(d.getElementById(id), "小窗缺少 " + id);
  }
});

test("还没有任务时给提示，且不显示操作按钮", async () => {
  const { $, d } = boot();
  $("#pipBtn").click();
  await sleep(60);
  assert.equal(d.getElementById("pipStep").textContent, "还没有开始任务。");
  for (const id of ["pipStart", "pipDone", "pipPause", "pipStuck"]) {
    assert.equal(shown(d, id), false, id + " 不该出现");
  }
});

test("拆解后小窗同步任务名、当前步骤和进度", async () => {
  const { d, w } = await ready();
  const acts = w.__st.actions;
  assert.ok(acts.length >= 2, "应该有步骤");
  assert.equal(d.getElementById("pipTask").textContent, "给阳台的花盆换个位置");
  // 不假设步骤来自模型还是本地模板，只要求小窗跟当前会话一致
  assert.equal(d.getElementById("pipStep").textContent, acts[0].t);
  assert.match(d.getElementById("pipCount").textContent, new RegExp("0 / " + acts.length));
  assert.equal(shown(d, "pipStart"), true, "没开始时应有「开始这一步」");
  assert.equal(d.getElementById("pipStart").textContent, "开始这一步");
});

test("小窗里开始、暂停、继续：时钟停住且按钮跟着变", async () => {
  const { d } = await ready();
  d.getElementById("pipStart").click();
  await sleep(1200);
  assert.equal(shown(d, "pipDone"), true);
  assert.equal(shown(d, "pipPause"), true);
  assert.match(d.getElementById("pipClock").textContent, /^\d{2}:\d{2}$/);

  d.getElementById("pipPause").click();
  await sleep(300);
  // 暂停后 running 会变 false，必须仍显示「继续」而不是回到「开始这一步」
  assert.equal(d.getElementById("pipStart").textContent, "继续");
  assert.equal(shown(d, "pipPaused"), true, "应显示已暂停");

  const frozen = d.getElementById("pipClock").textContent;
  await sleep(1200);
  assert.equal(d.getElementById("pipClock").textContent, frozen, "暂停后时钟不该继续走");

  d.getElementById("pipStart").click();
  await sleep(300);
  assert.equal(shown(d, "pipDone"), true, "继续后应回到运行态");
  assert.equal(shown(d, "pipPaused"), false);
});

test("小窗里点做完，主页面的进度跟着涨", async () => {
  const { d, w } = await ready();
  const acts = w.__st.actions;
  d.getElementById("pipStart").click();
  await sleep(400);
  d.getElementById("pipDone").click();
  await sleep(600);
  assert.equal(w.__st.done, 1, "主页面状态里应记为完成 1 步");
  assert.match(d.getElementById("pipCount").textContent, /^1 \/ /);
  if (acts.length > 1) {
    assert.equal(d.getElementById("pipStep").textContent, acts[1].t, "应换到下一步");
    assert.equal(shown(d, "pipStart"), true);
  }
});

test("小窗里点卡住，主页面弹出原因对话框", async () => {
  const { d, $ } = await ready();
  d.getElementById("pipStart").click();
  await sleep(300);
  d.getElementById("pipStuck").click();
  await sleep(300);
  assert.equal($("#stuckDlg").hidden, false, "主页面应弹出卡住弹窗");
});

test("切英文后小窗文案跟着变", async () => {
  const { d, $ } = await ready();
  $(".lang-opt[data-lang=\"en\"]").click();
  await sleep(300);
  assert.equal(d.querySelector(".pip-label").textContent, "Current task");
  assert.equal(d.getElementById("pipStart").textContent, "Start this step");
  assert.equal(d.getElementById("pipClose").textContent, "Close window");
});

test("浏览器没有画中画时，退到普通小窗且功能可用", async () => {
  const { w, $ } = boot({ noPip: true });
  $("#taskInput").value = "给阳台的花盆换个位置";
  $("#taskInput").dispatchEvent(new w.Event("input", { bubbles: true }));
  $("#startBtn").click();
  $("#granConfirm").click();
  await sleep(2600);
  $("#pipBtn").click();
  await sleep(200);

  assert.equal(w.__openCalls.length, 1, "应调用一次 window.open");
  assert.match(w.__openCalls[0].name, /unstuck_float/);
  const d = w.__popupDoc;
  assert.ok(d.getElementById("pipStep"), "小窗骨架应写进弹窗");
  assert.equal(d.getElementById("pipTask").textContent, "给阳台的花盆换个位置");
  assert.equal(shown(d, "pipStart"), true);
  // 提示要说清「不是置顶那种」
  assert.match($("#toast").textContent, /普通小窗/);
});

test("普通小窗里也能开始和做完", async () => {
  const { w, $ } = boot({ noPip: true });
  $("#taskInput").value = "给阳台的花盆换个位置";
  $("#taskInput").dispatchEvent(new w.Event("input", { bubbles: true }));
  $("#startBtn").click();
  $("#granConfirm").click();
  await sleep(2600);
  $("#pipBtn").click();
  await sleep(200);

  const d = w.__popupDoc;
  d.getElementById("pipStart").click();
  await sleep(400);
  assert.equal(w.__st.running, true, "小窗点开始应真的开始计时");
  d.getElementById("pipDone").click();
  await sleep(600);
  assert.equal(w.__st.done, 1, "小窗点做完应记一步");
});
