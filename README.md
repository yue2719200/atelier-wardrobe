# Atelier · 智能电子衣橱与 3D 穿搭助手

跨平台 PWA 网页应用 + Cloudflare Workers & KV（免费 1 GB 额度，免绑信用卡）全栈私人电子衣橱，兼顾**全衣物资产管理**与**双面 3D 穿搭试衣台**。电脑、iPhone、Android 浏览器打开即用，也可添加到主屏幕获得类原生 App 体验。

## 核心特性

- **拍照 / 电商官方图一键抠图 + 批量导入**
  - 支持手机拍照、相册选图、桌面端 `Ctrl+V` 直接粘贴官图、以及一次最多 20 张批量导入。
  - 内置毫秒级离线边缘去底 + 魔棒点除 + 擦除/恢复画笔 + 浏览器端离线 AI 深度抠图（`@imgly/background-removal`）。
  - 自动裁透明白边、提取衣物主色，并压缩为轻量透明 WebP（~60–150 KB/件）。
- **8 大类全衣物 + 正反面双面档案**
  - 覆盖：外套大衣、上装内搭、下装裤裙、袜子、鞋履、围巾帽饰、包袋配饰、内衣家居。
  - 正面必填、背面选填；支持四季、适温区间、厚薄、材质、尺码、单价、数量与收纳位置；内置私密衣物保护开关（默认隐藏且不参与日常穿搭推荐）。
- **官方品牌矢量图库与自由删减**
  - 内置 53 个分档品牌与 48 个自托管矢量 SVG 徽标，支持明暗主题自动反色；可在录入选择器与品牌图鉴墙一键删除/精简不买的品牌，并随时单个或全部恢复。
- **3D 旋转试衣台 + 2D 杂志拼贴画布**
  - Three.js 360° 拖拽旋转 7 部位叠穿人台（含袜子、围巾/帽饰、包配自动落位），转到背面自动展示真实背面抠图。
  - 支持逐层弹簧入场动效、双指缩放、单品上下/缩放实时微调持久化（`fitAdjust`），以及一键导出 `1080×1440` 高清 Lookbook 海报 PNG。
- **全衣物资产管家**
  - 收纳位置盘点地图、洗衣篮一键洗净回柜、智能出差/旅行打包清单（装箱打勾进度）、一键按季批量换季封存/启封、吃灰单品提醒与单次穿着成本（CPW）排行。
- **随意穿搭 + 天气/AI 推荐**
  - 单槽位加锁随机洗牌、内置免 API Key 实时天气（Open-Meteo）+ 色彩和谐推荐引擎、穿衣日记时间轴。
  - 可选接入个人 OpenAI 兼容大模型（对话造型师 / 视觉识图），API Key 仅保存在本机浏览器 `localStorage`，服务端绝不落盘。
- **双模式存储与安全机制**
  - 支持「Cloudflare KV 云端同步」与「纯本机 IndexedDB 离线体验」无缝切换。
  - 云端模式首次访问自助设置个人访问口令（PBKDF2-SHA256 100k 次加盐哈希 + `HttpOnly` HMAC Cookie），并支持一键导出/导入含全部正反面图片的完整 JSON 备份。

## 技术栈

- **前端**：React 19 + TypeScript + Vite 6 + Motion + Three.js + `@imgly/background-removal` + Lucide Icons
- **动效与移动端体验**：内置 `Motion` 物理弹簧导航滑块（`layoutId`）、卡片流式重排、滚动数字计数、桌面指针光斑与原生级移动端体验（紧凑顶栏、悬浮毛玻璃底部 Dock、单行横滑筛选与 7 部位槽位、iOS 风格 Bottom Sheet 抽屉与分步抠图，全面尊重 `prefers-reduced-motion`）
- **后端与托管**：Cloudflare Workers + Workers Static Assets + Cloudflare Workers KV

## 快速开始

### 1. 本地运行（免配置，可直接体验纯本机模式）

```bash
npm install
npm run dev
```

打开浏览器访问控制台输出的本地地址，点击「暂不登录，先用本机模式体验」即可直接使用全部抠图、3D 试衣与衣物管理功能。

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

## 公开仓库安全自检

```bash
npm run check:public
```

脚本会扫描公开仓库全部文件，确保不含真实 KV Namespace ID、个人部署域名、本机路径、私人邮箱或密钥凭据。

## 免责声明与商标说明

- 本项目内置的品牌名称与 SVG 徽标仅用于个人电子衣橱分类归档与开源演示；所有商标、徽标及品牌知识产权均归各自品牌权利人所有。
- 开源代码基于 [MIT License](./LICENSE) 发布。
