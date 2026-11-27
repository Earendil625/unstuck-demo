#!/bin/zsh
cd "$(dirname "$0")" || exit 1
echo "Unstuck 演示服务启动中… 浏览器会自动打开 http://localhost:8000"
echo "关掉这个窗口即停止。"
( sleep 1.5; open "http://localhost:8000" ) &
exec python3 server.py --port 8000
