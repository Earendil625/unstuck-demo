/* 前端直连配置。所有字段留空即可运行：页面会走免密钥通道，
   或通过本地 server.py 转发。

   想用自己的模型（例：DeepSeek / 智谱 / 硅基流动）有两种方式：
   1) 打开页面右下角「设置」填写 —— 只存在你自己浏览器的 localStorage；
   2) 本地临时用可填下面两项，但请不要把填了 key 的版本提交到 git。

   base: "https://api.deepseek.com/chat/completions"
   model: "deepseek-flash"
*/
window.UNSTUCK_CFG = { base: "", model: "", key: "" };
