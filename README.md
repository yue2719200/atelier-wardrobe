<div align="center">

![Atelier 智能电子衣橱与 AI 穿搭助手](./docs/media/hero-banner.png)

# Atelier · 智能电子衣橱与 AI 穿搭助手

**跨平台 PWA 网页应用 + Cloudflare Workers & KV（1 GB 免费存储，免绑信用卡）全栈私人电子衣橱**

[![React 19](https://img.shields.io/badge/React-19-181715?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Motion](https://img.shields.io/badge/Motion-Physics%20UI-181715?style=flat-square)](https://motion.dev/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20KV-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-b8936a?style=flat-square)](./LICENSE)

电脑、iPhone、Android 浏览器打开即用，添加到主屏幕即可获得原生 App 级体验。

</div>

---

## 界面实拍画廊

### 1. 原生 App 级手机端体验

51px 极简顶栏、悬浮毛玻璃灵动 Dock、折叠筛选与二级品类横滑、自由多层叠穿槽位、可折叠穿搭建议页，以及原生 iOS 风格 Bottom Sheet 抽屉：

![Atelier 移动端三联真机展示](./docs/media/mobile-trio.png)

### 2. 桌面端核心视图展示

| 8 大类衣橱 · 二级细分筛选 & 双行官方品牌标 | AI 真实试穿工坊 & 自由多层叠穿排序 |
| :---: | :---: |
| ![桌面端衣橱总览](./docs/media/desktop-closet-light.png) | ![桌面端 AI 试穿工坊](./docs/media/desktop-studio-ai.png) |

| Antigravity 私人造型师 · 可编辑穿衣日记 & 可折叠建议页 | 全衣物资产管家 & 48 官方品牌 SVG 图鉴墙 |
| :---: | :---: |
| ![桌面端穿搭建议页](./docs/media/desktop-suggest-light.png) | ![衣物管家与官方品牌 SVG 图鉴墙](./docs/media/desktop-manager-brands.png) |

---

## 核心特性

- **拍照 / 站内搜名字出官图一键抠图 + 批量导入**
  - 支持手机拍照、相册选图、桌面端 `Ctrl+V` 粘贴官图、**站内免 Key 输入衣服名称/货号直搜高清白底/平铺/背面官图点选 1 秒自动抠图**（含 Google 图片搜快捷跳转与粘贴图片链接直拉），以及一次最多 20 张批量极速导入。
  - 内置毫秒级离线边缘去底 + 魔棒点除 + 擦除/恢复画笔 + 浏览器端离线 AI 深度抠图（`@imgly/background-removal`）。
  - 自动裁透明白边、提取衣物主色，并压缩为轻量透明 WebP（~60–150 KB/件，1 GB 免费 KV 可存 6,500+ 件）。
- **8 大类全衣物 + 二级细分品类联动 + 正反双面档案 + 自定义排序**
  - 覆盖：外套大衣、上装内搭、下装裤裙、袜子、鞋履、围巾帽饰、包袋配饰、内衣家居；**选中任意大类自动展开对应二级细分品类条**（如上装下细分衬衫、卫衣/连帽衫、短袖/T恤、毛衣/针织衫等，已有件数优先排前并与品牌条实时联动）。
  - 正面必填、背面选填（背面图用于 AI 双视角/三视图实穿）；支持四季、适温区间、厚薄、材质、尺码、单价、数量与收纳位置；内置私密衣物保护开关。
  - **首页衣橱自定义排序、批量管理与单品预览抽屉**：支持桌面拖拽 / 手机按钮排序、批量多选改状态/换位置/排队修图识图/删除，以及点击衣物卡片弹出高定档案预览抽屉（正反高清翻看、CPW 单次成本、关联 Lookbook 与一键 `记穿 +1`）；批量导入可选入库后自动排队电脑洗图识图。
- **48 官方品牌矢量 SVG 双行清晰展示与自由删减**
  - 内置 53 个分档品牌与 48 个自托管官方矢量 SVG 徽标，支持明暗主题自动反色；卡片采用上行舒展官方标 + 下行完整品牌名双行排版，彻底消除宽幅 Logo 挤压文字截断。
  - 可在录入选择器与品牌图鉴墙一键删除/精简不买的品牌，并随时单个或全部恢复。
- **自由多层叠穿 + 电脑 Antigravity 云端 AI 真实试穿 & 棚拍洗图识图（免 API Key）+ 2D 杂志拼贴**
  - **自由多层叠穿 & 2D 拼贴导出**：支持最多 6 层上装/外套任意叠加（如衬衫叠卫衣再叠羽绒服），提供由内到外可视排序条与同屏快选；2D 自由拼贴画布支持一键导出 `1080×1350` 高清杂志风穿搭拼贴 PNG。
  - **零 API Key 自动真实试穿 & 棚拍洗图（本地信箱免沙盒联网架构）**：保存穿搭或查看 Lookbook 时一键派单至云端 KV 任务队列，支持 6 种「叠穿穿法快捷标签」（外套敞开、下摆露白边、露衬衫领/袖口、卷裤脚露中筒袜等）；单件修图支持自定义修图要求（去吊牌/去衣架/熨平/残缺局部图补全）并在洗图回传时自动识别品牌（自动匹配官方 SVG）、颜色、品类、季节与材质写回衣橱。本机 Antigravity Sidecar 守护进程低功耗接单处理并回传高清 WebP，一次生成跨设备永久零算力秒看。
- **全衣物资产管家**
  - 收纳位置盘点地图、洗衣篮一键洗净回柜、智能出差/旅行打包清单（装箱打勾进度）、一键按季批量换季封存/启封、吃灰单品提醒与单次穿着成本（CPW）排行。
- **随意穿搭 + Antigravity 私人造型师 + 可编辑穿衣日记**
  - 单槽位加锁随机洗牌、内置免 API Key 实时天气（Open-Meteo）+ 色彩和谐推荐引擎。
  - **电脑 Antigravity 私人造型师（免 Key）**：直接把衣橱可穿单品、实时天气与近期穿衣日记派给本机 Antigravity 定制 3 套多层叠穿方案（附 AffectUI 风格分步运行轨与造型师总评，看中可一键上工坊或直画实穿大片）；仍兼容个人 OpenAI 兼容文本接口。
  - **穿衣日记月历视图 & 可折叠建议页**：支持卡片流 / 月历视图切换、编辑改日期/补记与增删单品（自动校准穿次）；Lookbook 支持改名备注与一键「今日穿这套」；穿搭建议页支持聚焦分段切换与四区块点击折叠/隐藏记忆。
- **双模式存储与安全机制**
  - 支持「Cloudflare KV 云端同步」与「纯本机 IndexedDB 离线体验」无缝切换。
  - 云端模式首次访问自助设置个人访问口令（PBKDF2-SHA256 100k 次加盐哈希 + `HttpOnly` HMAC Cookie），并支持一键导出/导入含全部正反面图片的完整 JSON 备份。

## 技术栈

- **前端**：React 19 + TypeScript + Vite 6 + Motion + `@imgly/background-removal` + Lucide Icons
- **动效与移动端体验**：内置 `Motion` 物理弹簧导航滑块（`layoutId`）、卡片流式重排、滚动数字计数、AffectUI 分步状态轨、桌面指针光斑与原生级移动端体验（紧凑顶栏、悬浮毛玻璃底部 Dock、单行横滑筛选与叠穿槽位、iOS 风格 Bottom Sheet 抽屉与分步抠图，全面尊重 `prefers-reduced-motion`）
- **后端与托管**：Cloudflare Workers + Workers Static Assets + Cloudflare Workers KV

## 快速开始

### 1. 本地运行（免配置，可直接体验纯本机模式）

```bash
npm install
npm run dev
```

打开浏览器访问控制台输出的本地地址，点击「仅在本设备本地使用」即可直接体验全部抠图、二级分类衣橱、自定义排序、2D 拼贴与衣物管理功能（支持一键载入 7 件内置双面样衣）。

### 2. 三步免费部署到 Cloudflare Workers + KV（无需信用卡）

1. **安装依赖并登录 Wrangler**：
   ```bash
   npm install
   npx wrangler@4 login
   ```
2. **创建独立的 KV 命名空间**：
   ```bash
   npx wrangler@4 kv namespace create wardrobe_assistant_kv
   ```
   复制命令输出的 `id`，填入项目根目录 [`wrangler.jsonc`](./wrangler.jsonc) 的 `kv_namespaces[0].id`（替换 `REPLACE_WITH_YOUR_KV_NAMESPACE_ID`）。
3. **构建并上线**：
   ```bash
   npm run deploy
   ```
   部署完成后打开你的 `*.workers.dev` 网址，首次访问设置自己的私人访问口令即可开始跨设备同步。

### 3. 可选：启用本机 Antigravity 自动画图与私人造型师桥接（免 API Key）

1. 在部署完成后的目录运行一次性初始化脚本（自动向远程 KV `sys:bridge` 写入令牌哈希，并在本机生成未入库的 `bridge.config.json`）：
   ```bash
   node scripts/setup-bridge.mjs --api-base https://your-worker.workers.dev
   ```
2. 将 `scripts/antigravity-bridge.mjs` 配置为本机 Antigravity Sidecar 常驻进程（或在终端用 `node scripts/antigravity-bridge.mjs --once` 测试连通性），即可在网页端免 Key 使用「派电脑画试穿」「派电脑洗图识图」与「电脑 Antigravity 私人造型师」。

## 公开仓库安全自检

```bash
npm run check:public
```

脚本会扫描公开仓库全部文件，确保不含真实 KV Namespace ID、个人部署域名、本机路径、私人邮箱或密钥凭据。

## 免责声明与商标说明

- 本项目内置的品牌名称与 SVG 徽标仅用于个人电子衣橱分类归档与开源演示；所有商标、徽标及品牌知识产权均归各自品牌权利人所有。
- 开源代码基于 [MIT License](./LICENSE) 发布。
