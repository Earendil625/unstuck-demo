#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Unstuck demo 本地服务（可选）

作用有两个：
1) 直接托管这个文件夹，用 http://localhost:8000 打开演示页（比 file:// 更稳）；
2) 提供 /api/chat 转发，让页面能调用任何 OpenAI 兼容接口，密钥留在本机、不进浏览器。

默认转发到免密钥的 text.pollinations.ai，什么 key 都不填也能跑。

用法：
    python3 server.py
    python3 server.py --port 8080

想换成有免费额度、更稳的国产模型（例：智谱 GLM-4-Flash 免费）：
    API_BASE=https://open.bigmodel.cn/api/paas/v4/chat/completions \
    API_MODEL=glm-4-flash \
    API_KEY=你的key \
    python3 server.py

或写一个 config.json 放同目录：
    {"base": "https://api.siliconflow.cn/v1/chat/completions",
     "model": "Qwen/Qwen2.5-7B-Instruct", "key": "sk-xxx"}
"""
import argparse
import json
import time
import os
import pathlib
import sys
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = pathlib.Path(__file__).resolve().parent

DEFAULT_BASE = "https://text.pollinations.ai/openai"
DEFAULT_MODEL = "openai"


def load_cfg():
    cfg = {"base": os.environ.get("API_BASE", DEFAULT_BASE),
           "model": os.environ.get("API_MODEL", DEFAULT_MODEL),
           "key": os.environ.get("API_KEY", ""),
           "provider": os.environ.get("API_PROVIDER", "auto"),
           "effort": os.environ.get("API_EFFORT", "")}
    f = ROOT / "config.json"
    if f.exists():
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
            for k in ("base", "model", "key", "provider", "effort"):
                if data.get(k):
                    cfg[k] = data[k]
        except Exception as e:
            print("[warn] config.json 解析失败，忽略：%s" % e)
    return cfg


CFG = load_cfg()


def normalize_body(body):
    """让同一份前端代码适配不同厂商：OpenAI 推理模型要 max_completion_tokens、
    不支持 temperature；DeepSeek 用 reasoning_effort 控制思考强度。"""
    model = (body.get("model") or CFG["model"] or "").lower()
    provider = (CFG.get("provider") or "auto").lower()
    is_reasoning = model.startswith(("o1", "o3", "o4", "gpt-5", "gpt5")) or "reasoning" in model

    if is_reasoning:
        if "max_tokens" in body:
            body["max_completion_tokens"] = body.pop("max_tokens")
        body.pop("temperature", None)
        if CFG.get("effort"):
            body["reasoning_effort"] = CFG["effort"]
    elif provider == "deepseek" or "deepseek" in model:
        body["reasoning_effort"] = CFG.get("effort") or "low"
    else:
        body.pop("reasoning_effort", None)
    return body


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
        self.send_header("Access-Control-Expose-Headers", "X-Model, X-Duration")

    def end_headers(self):
        self._cors()
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        clean = self.path.split("?")[0]
        if clean == "/api/config":
            self._json(200, {"provider": CFG.get("provider", ""), "model": CFG["model"],
                             "base": CFG["base"], "hasKey": bool(CFG["key"])})
            return
        if clean in ("/config.json", "/server.py"):
            self.send_error(403, "forbidden")
            return
        if self.path in ("/", ""):
            self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        if self.path.rstrip("/") != "/api/chat":
            self.send_error(404, "only /api/chat")
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length) or b"{}")
        except Exception as e:
            self._json(400, {"error": "bad json: %s" % e})
            return

        messages = payload.get("messages") or []
        if not messages:
            self._json(400, {"error": "messages required"})
            return

        asked = (payload.get("model") or "").strip()
        model = asked if asked and asked not in ("openai", "openai-fast", "default") else CFG["model"]
        body = json.dumps({
            "model": model,
            "temperature": payload.get("temperature", 0.4),
            "messages": messages,
        }).encode("utf-8")

        headers = {"Content-Type": "application/json"}
        if CFG["key"]:
            headers["Authorization"] = "Bearer " + CFG["key"]

        body = json.dumps(normalize_body(json.loads(body))).encode("utf-8")
        req = urllib.request.Request(CFG["base"], data=body, headers=headers, method="POST")
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                raw = resp.read().decode("utf-8", "replace")
            # 原样透传 OpenAI 结构；页面同时兼容 {text: ...}
            try:
                self._json(200, json.loads(raw), {"X-Model": CFG["model"], "X-Duration": "%.2f" % (time.time() - t0)})
            except Exception:
                self._json(200, {"text": raw}, {"X-Model": CFG["model"], "X-Duration": "%.2f" % (time.time() - t0)})
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:400]
            # 有些模型对参数更挑剔：把 max_completion_tokens 换回 max_tokens 再试一次
            if e.code == 400 and "max_completion_tokens" in detail:
                fixed = json.loads(body)
                if "max_completion_tokens" in fixed:
                    fixed["max_tokens"] = fixed.pop("max_completion_tokens")
                req2 = urllib.request.Request(CFG["base"], data=json.dumps(fixed).encode(),
                                             headers=headers, method="POST")
                try:
                    with urllib.request.urlopen(req2, timeout=60) as r2:
                        self._json(200, json.loads(r2.read().decode("utf-8", "replace")),
                                   {"X-Model": CFG["model"], "X-Duration": "%.2f" % (time.time() - t0)})
                        return
                except Exception:
                    pass
            self._json(e.code, {"error": detail})
        except Exception as e:
            self._json(502, {"error": str(e)})

    def _json(self, code, obj, extra=None):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        if extra:
            for k, v in extra.items():
                self.send_header(k, v)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self._cors()
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):
        sys.stderr.write("  %s\n" % (fmt % args))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=0)
    args = ap.parse_args()
    port = args.port or int(os.environ.get("PORT", "8000"))

    srv = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print("Unstuck demo → http://localhost:%d" % port)
    print("上游：%s  模型：%s  key：%s" % (CFG["base"], CFG["model"], "已配置" if CFG["key"] else "无（免密钥通道）"))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")


if __name__ == "__main__":
    main()
