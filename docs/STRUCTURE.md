# 目录结构

一句话：**能跑的东西放根目录，给人读的放 `docs/`，图片放 `assets/`，一次性脚本放 `tools/`。**

## 现在的样子

```
unstuck-demo/
├─ index.html                演示页、样式和任务交互
├─ server.py                 本地服务：托管静态文件 + /api/chat 转发
├─ config.js                 前端直连配置（浏览器可见，key 留空）
├─ config.example.json       服务端配置模板（复制成 config.json 再用）
├─ start-mac.command         Mac 双击启动
├─ start-windows.bat         Windows 双击启动
├─ README.md                 第一入口
├─ docs/
│  ├─ STRUCTURE.md           本文件：目录与文件职责
│  ├─ FEATURES.md            功能汇总 + 分支台账
│  ├─ CONTRIBUTING.md        怎么改、怎么存档、怎么回退
│  └─ CHANGELOG.md           逐次改动记录
├─ assets/
│  ├─ qr-share.png           线上版二维码（投屏最后一页）
│  ├─ iceberg.webp           透明冰山插图
│  ├─ iceberg-ocean.webp     海面背景
│  ├─ candle-study.webp       古典木桌背景
│  ├─ iceberg-melt-mask.js    冰山边缘融化顺序
│  └─ iceberg-melt.js        按进度绘制冰山和倒影
├─ tools/
│  ├─ make-qr.py             重新生成二维码
│  ├─ check-model.py         检查模型通道
│  └─ make-iceberg-mask.py   更换冰山素材后重新生成遮罩
├─ tests/
│  ├─ pause-resume.cjs       计时、暂停、拆解弹窗和对话测试
│  └─ pip-window.cjs         悬浮窗联动测试
├─ .github/
│  └─ PULL_REQUEST_TEMPLATE.md
├─ .gitattributes
└─ .gitignore
```

## 五条不能动的规矩

1. **`index.html` 必须和 `server.py` 同级。** `server.py` 以自己所在目录当网站根目录（`ROOT = Path(__file__).resolve().parent`），挪走就直接 404。
2. **两个启动脚本必须和 `server.py` 同级。** 它们都是先 `cd` 到自己所在目录，再执行 `python3 server.py`。
3. **`config.json` 不进仓库。** 里面有 key，`.gitignore` 已经挡住，别用 `git add -f` 硬塞。
4. **`index.html` 保持单文件。** 这是这个项目的核心约定：无框架、无构建步骤、双击就能开。别为了「看起来更工程化」把它拆成 `app.js` / `style.css`。
5. **根目录只放 `README.md` 一份文档。** 其余中文文档一律进 `docs/`。

## 改东西的时候动哪儿

| 你要改 | 动这个 | 注意 |
|---|---|---|
| 界面、样式、交互、文案 | `index.html` | 样式在顶部 `<style>`，逻辑在同一文件底部 `<script>`；颜色只改 `:root` 的 OKLCH 令牌，不写死数值 |
| 拆解提示词、步数档位 | `index.html` 里的 system prompt 与 `granStepCount()` | 改完在 `docs/CHANGELOG.md` 记一条 |
| 模型、接口地址、key | 页面设置面板 / 环境变量 / `config.json` | 三种方式优先级写在 README |
| 本地服务、限流、`/api/chat` | `server.py` | 只影响本地；线上是托管部署 |
| 二维码 | `tools/make-qr.py` | 默认输出到 `assets/` |
| 协作文档 | `docs/*.md` | 根目录只留 README |

## 新增文件放哪

- 图片、音频、字体 → `assets/`
- 一次性脚本（生成二维码、体检、导出） → `tools/`
- 给人读的说明、方案、记录 → `docs/`
- 运行时才会加载的（`.html`、`.js`、配置 `.json`、启动脚本） → 根目录，因为服务端拿根目录当站点根

## 为什么运行时文件不搬进子目录

试过把 `server.py` 挪进 `scripts/`，结果它会把 `scripts/` 当成站点根，页面全 404。要么改 `ROOT` 指向上级目录，要么改启动脚本的 `cd` 和调用路径——三处一起动，还容易在 Windows 上出错。

根目录这几个文件是「一次部署的完整运行单元」，它们本来就是一组，放在一起是对的。真正该分层的文档和素材已经分出来了。
