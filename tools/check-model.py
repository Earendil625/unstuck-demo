#!/usr/bin/env python3
"""按 config.json（或环境变量）实测拆解模型是否可用。

用法：
    python3 tools/check-model.py                 # 跑两个真实用例
    python3 tools/check-model.py --rounds 3      # 连打 3 轮，看限流

它发的是页面里真实用的那两段 prompt：
  1) 首次拆解（整个任务 -> 3~6 步）
  2) 卡住了二次拆分（单步 -> 更小的动作）
输出：HTTP 状态、耗时、模型名、解析出的步骤数，以及失败原因原文。
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_cfg():
    cfg = {
        "base": os.environ.get("API_BASE", ""),
        "model": os.environ.get("API_MODEL", ""),
        "key": os.environ.get("API_KEY", ""),
        "provider": os.environ.get("API_PROVIDER", ""),
    }
    f = ROOT / "config.json"
    if f.exists():
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
            for k in cfg:
                if data.get(k):
                    cfg[k] = data[k]
        except Exception as e:
            print("[warn] config.json 解析失败：%s" % e)
    return cfg


SYSTEM_ZH = (
    "你是把模糊任务拆成具体动作的助手，只输出 JSON。"
)

FIRST = (
    "任务：写一份物理实验报告\n"
    "要求：每个动作 2 分钟内完成、不需要任何判断、做完后纸上或文件里多出具体的东西；"
    "不要写“打开/准备/整理/查看”。\n"
    "只输出 JSON 对象：{\"steps\":[{\"t\":\"\",\"out\":\"\",\"sec\":60}]}"
)

SPLIT = (
    "用户在这一步卡住了，请把这一步单独拆成 3 个更小的动作。\n"
    "整个任务：写一份物理实验报告\n"
    "卡住的步骤：把实验数据抄到表格里\n"
    "这一步原本要产出：一张填了数据的表格\n"
    "用户说卡住的原因：数据太乱，不知道从哪开始抄\n"
    "要求：每个动作 2 分钟内完成、不需要任何判断、做完后纸上或文件里多出具体的东西；"
    "不要写“打开/准备/整理/查看”。\n"
    "只输出 JSON 对象：{\"steps\":[{\"t\":\"\",\"out\":\"\",\"sec\":60}]}"
)


def parse_steps(text):
    """和页面里的 parseActions 一样：先剥 ``` 围栏，再找最外层 JSON。"""
    if not text:
        return []
    t = re.sub(r"```(?:json)?", "", text).strip()
    for m in re.finditer(r"\{[\s\S]*\}", t):
        try:
            obj = json.loads(m.group(0))
        except Exception:
            continue
        steps = obj.get("steps") if isinstance(obj, dict) else obj
        if isinstance(steps, list):
            out = [s for s in steps if isinstance(s, dict) and (s.get("t") or "").strip()]
            if out:
                return out
    return []


def call(cfg, user, want_json=True, timeout=60):
    body = {
        "model": cfg["model"],
        "temperature": 0.3,
        "max_tokens": 1200,
        "messages": [
            {"role": "system", "content": SYSTEM_ZH},
            {"role": "user", "content": user},
        ],
    }
    if want_json:
        body["response_format"] = {"type": "json_object"}
    req = urllib.request.Request(
        cfg["base"],
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + cfg["key"],
        },
        method="POST",
    )
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode("utf-8", "replace")
            return r.status, time.time() - t0, raw, None
    except urllib.error.HTTPError as e:
        return e.code, time.time() - t0, e.read().decode("utf-8", "replace"), None
    except Exception as e:
        return 0, time.time() - t0, "", str(e)


def content_of(raw):
    try:
        d = json.loads(raw)
    except Exception:
        return ""
    try:
        return d["choices"][0]["message"]["content"] or ""
    except Exception:
        return d.get("text") or ""


def run_case(cfg, name, prompt, want_json=True):
    status, secs, raw, err = call(cfg, prompt, want_json)
    if err:
        print("  %-10s 连接失败：%s" % (name, err))
        return False
    if status != 200:
        snippet = re.sub(r"\s+", " ", raw)[:200]
        print("  %-10s HTTP %s  %.1fs  %s" % (name, status, secs, snippet))
        return False
    text = content_of(raw)
    steps = parse_steps(text)
    print("  %-10s HTTP 200  %.2fs  步骤 %d" % (name, secs, len(steps)))
    for s in steps[:6]:
        print("      - %s → %s (%ss)" % (s.get("t", ""), s.get("out", ""), s.get("sec", "")))
    if not steps:
        print("      原始返回：%s" % re.sub(r"\s+", " ", text)[:200])
    return len(steps) >= 2


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rounds", type=int, default=1, help="连打几轮，默认 1")
    a = ap.parse_args()

    cfg = load_cfg()
    if not cfg["key"]:
        print("没有 key：填 config.json 的 key，或 export API_KEY=...")
        return 2
    print("base  : %s" % cfg["base"])
    print("model : %s" % cfg["model"])
    print("key   : %s***%s（%d 位）" % (cfg["key"][:6], cfg["key"][-4:], len(cfg["key"])))
    print()

    ok = True
    for i in range(a.rounds):
        if a.rounds > 1:
            print("第 %d 轮" % (i + 1))
        ok &= run_case(cfg, "首次拆解", FIRST)
        ok &= run_case(cfg, "二次拆分", SPLIT)
        if not ok and i == 0:
            print("\n  试试去掉 response_format 再跑一次（有些模型不支持 json_object）：")
            ok2 = run_case(cfg, "首次(裸)", FIRST, want_json=False)
            ok2 &= run_case(cfg, "二次(裸)", SPLIT, want_json=False)
            ok = ok2
            break
        print()

    print("结论：%s" % ("两个用例都通过" if ok else "有失败，见上面原文"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
