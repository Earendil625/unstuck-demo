#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成分享二维码。

用法：
    python3 tools/make-qr.py                        # 局域网：8000 端口 + 本机 IP
    python3 tools/make-qr.py --port 8080
    python3 tools/make-qr.py --lang cn              # 只生成中文版
    python3 tools/make-qr.py --url "https://xxx/?sharecode=abc" --prefix qr-share
    python3 tools/make-qr.py --out-dir .            # 改到别的目录输出

默认输出到仓库的 assets/ 目录。

依赖：pip install qrcode pillow
换 WiFi 或换电脑后 IP 会变，重跑一次这个脚本即可。
"""
import argparse
import os
import socket
import subprocess
import sys

import qrcode
from qrcode.constants import ERROR_CORRECT_H
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

FONT_CN = "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"
FONT_EN = "/System/Library/Fonts/Helvetica.ttc"


def lan_ip():
    """取本机在局域网中的地址：先读 Wi-Fi 网卡，再回退到路由探测。"""
    for iface in ("en0", "en1"):
        try:
            out = subprocess.check_output(["ipconfig", "getifaddr", iface],
                                          text=True, stderr=subprocess.DEVNULL).strip()
            if out and not out.startswith("169.254"):
                return out
        except Exception:
            pass
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def make(url, out, title, hint, font_path, qr_box=13, pad=40):
    qr = qrcode.QRCode(version=None, error_correction=ERROR_CORRECT_H,
                       box_size=qr_box, border=3)
    qr.add_data(url)
    qr.make(fit=True)
    q = qr.make_image(fill_color="#141414", back_color="white").convert("RGB")

    f1 = ImageFont.truetype(font_path, 30)
    f2 = ImageFont.truetype(font_path, 24)
    f3 = ImageFont.truetype(font_path, 21)
    probe = ImageDraw.Draw(Image.new("RGB", (10, 10), "white"))
    text_w = max(int(probe.textlength(t, font=f))
                 for t, f in [(title, f1), (url, f2), (hint, f3)])

    W = max(q.width, text_w) + pad * 2
    H = q.height + pad * 2 + 128
    card = Image.new("RGB", (W, H), "white")
    card.paste(q, ((W - q.width) // 2, pad))
    d = ImageDraw.Draw(card)
    y = pad + q.height + 24
    d.text((pad, y), title, font=f1, fill="#141414")
    d.text((pad, y + 42), url, font=f2, fill="#0F6E56")
    d.text((pad, y + 80), hint, font=f3, fill="#6B6B6B")
    card.save(out, "PNG")
    print("%-22s %s" % (out, url))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--lang", choices=["cn", "en", "both"], default="both")
    ap.add_argument("--url", help="完整地址（含 sharecode 等参数），优先于 --port / 局域网 IP")
    ap.add_argument("--prefix", default="qr-demo", help="输出文件名前缀，默认 qr-demo")
    ap.add_argument("--out-dir", default=None, help="输出目录，默认仓库里的 assets/")
    a = ap.parse_args()

    out_dir = a.out_dir or os.path.join(ROOT, "assets")
    os.makedirs(out_dir, exist_ok=True)

    if a.url:
        base_cn = a.url.strip()
        print("使用指定地址：%s" % base_cn)
        hint_cn = "扫码即可打开，无需同一 WiFi"
        hint_en = "Scan to open — no need to be on the same Wi-Fi"
    else:
        base_cn = "http://%s:%d/" % (lan_ip(), a.port)
        print("局域网地址：%s（手机需与本机连同一 WiFi）" % base_cn)
        hint_cn = "同一 WiFi · 电脑上先运行演示服务"
        hint_en = "Same Wi-Fi · keep the demo server running"

    sep = "&" if "?" in base_cn else "?"
    if a.lang in ("cn", "both"):
        make(base_cn, os.path.join(out_dir, "%s-cn.png" % a.prefix), "扫码打开 Unstuck 演示页", hint_cn, FONT_CN)
    if a.lang in ("en", "both"):
        make(base_cn + sep + "lang=en", os.path.join(out_dir, "%s-en.png" % a.prefix),
             "Scan to open the Unstuck demo", hint_en, FONT_EN)
    return 0


if __name__ == "__main__":
    sys.exit(main())
