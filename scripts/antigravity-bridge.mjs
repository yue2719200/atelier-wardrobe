/**
 * Atelier 云端画图桥接守护进程（Antigravity Sidecar · 本地信箱零沙盒网络架构）
 * - 全部网络 I/O（轮询、认领、下载参考图、Chrome 压缩/精抠、回传 KV）均由本机非沙盒守护进程完成
 * - 被唤起的 Antigravity 会话零终端命令、零网络请求：仅纯本地 read_file → image-generator → write_file(result.json)
 * - 守护进程每 2 秒扫描 .tryon-work/<jobId>/result.json 自动完成压缩回传与清理
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOG_FILE = path.join(__dirname, 'bridge.log');
const MAX_LOG_BYTES = 512 * 1024;
const DISPATCH_COOLDOWN_MS = 6 * 60 * 1000;

let busyUntilMs = 0;
let activeJobId = null;
const processingResults = new Set();

function log(level, msg) {
  const line = `${new Date().toISOString()} [${level}] ${msg}`;
  console.log(line);
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > MAX_LOG_BYTES) {
      fs.writeFileSync(LOG_FILE, `${line}\n`, 'utf8');
    } else {
      fs.appendFileSync(LOG_FILE, `${line}\n`, 'utf8');
    }
  } catch {
    // ignore
  }
}

function loadConfig() {
  const candidates = [
    process.env.ATELIER_BRIDGE_CONFIG,
    path.join(__dirname, 'bridge.config.json'),
    path.join(os.homedir(), '.gemini', 'config', 'sidecars', 'atelier-tryon-bridge', 'bridge.config.json'),
    path.join(process.cwd(), 'bridge.config.json'),
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (!raw.apiBase || !raw.bridgeToken) {
        throw new Error(`配置文件缺少 apiBase 或 bridgeToken: ${p}`);
      }
      return {
        apiBase: String(raw.apiBase).replace(/\/+$/, ''),
        bridgeToken: String(raw.bridgeToken).trim(),
        workspaceDir: raw.workspaceDir ? String(raw.workspaceDir) : process.cwd(),
        pollIntervalSec: Math.max(8, Number(raw.pollIntervalSec) || 15),
        configPath: p,
      };
    }
  }
  throw new Error('未找到 bridge.config.json，无法启动 Atelier 云端画图桥接。');
}

function runCli(cfg, args, timeoutMs = 90000) {
  const cliPath = path.join(cfg.workspaceDir, 'scripts', 'tryon-job-cli.mjs');
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [cliPath, ...args],
      {
        cwd: cfg.workspaceDir,
        env: { ...process.env, ATELIER_BRIDGE_CONFIG: cfg.configPath },
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || stdout || err.message || String(err)).trim().slice(0, 400)));
          return;
        }
        resolve(stdout.trim());
      }
    );
  });
}

function buildMailboxPrompt(manifest) {
  const { job, workDir, resultFilePath, downloadedFiles, suggestedPrompt } = manifest;
  const normWork = String(workDir).replace(/\\/g, '/');
  const normManifest = `${normWork}/job.json`;
  const normResult = String(resultFilePath || `${normWork}/result.json`).replace(/\\/g, '/');
  const titleHint =
    job.kind === 'garment_wash'
      ? `单件棚拍白底洗图（${job.garmentName || job.garmentId}）`
      : `整套 AI 真实试穿大片（${job.outfitName || job.outfitId || job.id}）`;

  const refPaths = [];
  if (downloadedFiles?.avatar) refPaths.push(`- 本人全身参考照: ${String(downloadedFiles.avatar).replace(/\\/g, '/')}`);
  if (downloadedFiles?.source) refPaths.push(`- 待洗单品原图: ${String(downloadedFiles.source).replace(/\\/g, '/')}`);
  if (Array.isArray(downloadedFiles?.items)) {
    for (const it of downloadedFiles.items) {
      if (it.front) refPaths.push(`- [${it.slot}] ${it.name} 正面图: ${String(it.front).replace(/\\/g, '/')}`);
      if (it.back) refPaths.push(`- [${it.slot}] ${it.name} 背面图: ${String(it.back).replace(/\\/g, '/')}`);
    }
  }

  const autoMetaBlock =
    job.kind === 'garment_wash' && job.autoFillMeta !== false
      ? [
          `   - **同时必须根据你看到的衣服原图，识别并附带 autoMeta 对象到 result.json 中，用于自动填写衣橱档案**（不可乱猜未看到的品牌，若能从 Logo/领标/特征明确认出请优先使用以下官方标准品牌名）：`,
          `     * 常见标准品牌名：Ralph Lauren 拉夫劳伦 | Lacoste 鳄鱼 | 始祖鸟 Arc’teryx | DESCENTE 迪桑特 | LOEWE 罗意威 | Dior 迪奥 | Thom Browne | Tommy Hilfiger | Maison Margiela 马吉拉 | Moncler 盟可睐 | Canada Goose 加拿大鹅 | Burberry 博柏利 | GUCCI 古驰 | PRADA 普拉达 | Louis Vuitton 路易威登 | Balenciaga 巴黎世家 | Bottega Veneta 葆蝶家 | Stone Island 石头岛 | Acne Studios | AMI Paris | Nike | Adidas | New Balance | Lululemon | 优衣库 Uniqlo | MUJI 无印良品 | COS | Theory | Massimo Dutti | 北面 The North Face | Patagonia 巴塔哥尼亚 | Salomon 萨洛蒙 | Carhartt WIP`,
          `     * category 仅限：outerwear | top | bottom | socks | shoes | scarf_hat | bag_acc | innerwear`,
          `     * colorName/colorHex 请选最贴近项：曜石黑(#1C1C1E) / 炭灰(#4B5056) / 浅灰(#A5AAB0) / 纯净白(#F4F4F2) / 奶油米白(#EAE2D3) / 卡其燕麦(#C6B092) / 焦糖棕(#7B4F35) / 海军蓝(#22334C) / 牛仔蓝(#4A6FA5) / 雾霾浅蓝(#8FAEC7) / 军绿/橄榄(#4F5D46) / 松石绿(#2D6A5B) / 酒红(#7C2634) / 正红/橘红(#C84337) / 柔雾粉(#DBA6AE) / 姜黄(#D4A13B) / 薰衣草紫(#7A6B9C)`,
          `     * seasons 元素仅限：spring | summer | autumn | winter；tempRange 元素仅限：freezing | cool | mild | hot；thickness 仅限：thin | medium | thick；styles 元素仅限：minimal | commute | casual | sport | street | outdoor | vintage`,
          `     * result.json 示例：`,
          `       {"imagePath": "<绝对路径>", "caption": "已去吊牌并洗成棚拍白底图", "autoMeta": {"name": "海军蓝 Ralph Lauren 牛津纺长袖衬衫", "category": "top", "subCategory": "衬衫", "brand": "Ralph Lauren 拉夫劳伦", "colorName": "海军蓝", "colorHex": "#22334C", "seasons": ["spring", "autumn"], "tempRange": ["cool", "mild"], "thickness": "thin", "material": "纯棉", "styles": ["commute", "casual"]}}`,
        ]
      : [
          `   {"imagePath": "<image-generator返回的完整绝对路径>", "caption": "一句话中文成图说明"}`,
        ];

  return [
    `【无人值守预先授权 · Atelier 云端自动画图（纯本地免联网模式）】`,
    `本任务已获主人预先授权自动执行，严禁停在人工确认步，也**严禁运行任何 shell/terminal 联网命令**（所有衣物图已由本机守护进程提前下载到本地磁盘，结果写完 JSON 后由守护进程自动上传云端）。`,
    `任务 ID：${job.id}｜类型：${titleHint}`,
    job.customNote ? `用户明确修图/穿法要求：${job.customNote}` : '',
    ``,
    `已准备好的本地参考图片：`,
    ...(refPaths.length ? refPaths : [`- 请查看 ${normManifest}`]),
    ``,
    `请严格按以下 3 步纯本地连续完成：`,
    `1. 用 read_file 查看上述已下载的本地衣物/本人参考图（以及按需查看 ${normManifest}），准确识别每件衣物的真实品牌（含刺绣Logo/领标）、颜色、面料、品类、廓形与细节。`,
    `2. 调用内置 image-generator 子智能体（invoke_subagent，TypeName="image-generator"）生成高清图片：`,
    `   - 结合你刚看到的真实图片细节与下方参考英文提示词，写出极其准确详尽的视觉提示词；`,
    `   - ${job.kind === 'garment_wash' ? '本次为单件棚拍洗图/修图：必须严格执行用户的修图要求（如去吊牌/去挂绳/去衣架/去水印/拉平下摆/补全残缺），生成纯白背景 (#FFFFFF)、无衣架无吊牌无人体的 3D 隐形模特（Ghost Mannequin）棚拍商品图，居中留白，无任何文字水印。' : '本次为整套真实试穿大片：必须生成真实人体自然穿着、多层次叠穿分明（领口/衣襟/下摆/袖口自然错落与真实压叠阴影）的高定杂志写实大片，无任何文字水印。'}`,
    `   - 等待 image-generator 返回生成的本地图片绝对路径。`,
    `3. 拿到图片路径后，立刻用 write_file（Overwrite=true）写入交接文件 ${normResult}，内容为严格 JSON：`,
    ...autoMetaBlock,
    `   （若因异常未能生成图片，请写入 {"error": "<简明中文原因>"}。）`,
    `4. 写完 ${normResult} 后直接回复一句中文简报即可（本机守护进程会在 2 秒内自动压缩/精抠并回传云端，不要改代码也不要写 context 日志）。`,
    ``,
    `--- 参考生图提示词 (suggestedPrompt) ---`,
    suggestedPrompt || '',
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

async function triggerAntigravityConversation(job, prompt) {
  const agentapiExe = String(process.env.ANTIGRAVITY_AGENTAPI_EXE || '').trim();
  if (agentapiExe && fs.existsSync(agentapiExe)) {
    return await new Promise((resolve, reject) => {
      const child = spawn(agentapiExe, ['agentapi', 'new-conversation', '--', prompt], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d.toString('utf8')));
      child.stderr.on('data', (d) => (err += d.toString('utf8')));
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) {
          resolve({ via: 'agentapi', output: out.trim().slice(0, 220) });
        } else {
          reject(new Error(`agentapi exited ${code}: ${(err || out).trim().slice(0, 300)}`));
        }
      });
    });
  }

  const lsAddr = String(process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const csrf = String(process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
  if (lsAddr && csrf) {
    const body = {
      title: `Atelier 自动画图 · ${job.outfitName || job.garmentName || job.id}`,
      model: 'flash',
      tags: ['atelier-tryon'],
      prompt: [{ text: prompt }],
    };
    if (process.env.ANTIGRAVITY_PROJECT_ID) {
      body.projectId = process.env.ANTIGRAVITY_PROJECT_ID;
    }
    const res = await fetch(`http://${lsAddr}/product.v1.ConversationService/CreateConversation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': csrf,
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`ConversationService HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    return { via: 'ConversationService', output: text.slice(0, 220) };
  }

  throw new Error(
    '未检测到 ANTIGRAVITY_AGENTAPI_EXE 或 ANTIGRAVITY_LS_ADDRESS，请在 Antigravity Automations 面板中启用本 Sidecar。'
  );
}

/** 每 2 秒纯本地扫描 .tryon-work/<jobId>/result.json 并自动压缩回传云端 */
async function scanLocalResults(cfg) {
  const workRoot = path.join(cfg.workspaceDir, '.tryon-work');
  if (!fs.existsSync(workRoot)) return;
  const entries = fs.readdirSync(workRoot, { withFileTypes: true });
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const jobId = ent.name;
    if (processingResults.has(jobId)) continue;
    const resFile = path.join(workRoot, jobId, 'result.json');
    if (!fs.existsSync(resFile)) continue;

    let parsed = null;
    try {
      const raw = fs.readFileSync(resFile, 'utf8').trim();
      if (!raw) continue;
      parsed = JSON.parse(raw);
    } catch {
      // 文件可能正在写入中，2 秒后再试
      continue;
    }

    processingResults.add(jobId);
    try {
      if (parsed.error) {
        log('WARN', `收到本地失败回执 ${jobId}: ${parsed.error}`);
        await runCli(cfg, ['fail', jobId, String(parsed.error)]);
      } else if (Array.isArray(parsed.suggestions) || Array.isArray(parsed.stylistSuggestions)) {
        log('INFO', `收到本地私人造型师回执 ${jobId}，开始回传搭配方案至云端…`);
        const out = await runCli(cfg, ['complete-json', jobId], 60000);
        log('INFO', `回传造型方案成功 (${jobId}): ${out}`);
      } else if (parsed.imagePath) {
        if (!fs.existsSync(parsed.imagePath)) {
          log('WARN', `结果图片路径暂不存在 (${jobId}): ${parsed.imagePath}`);
          await runCli(cfg, ['fail', jobId, `生成图片路径不存在：${parsed.imagePath}`]);
        } else {
          log('INFO', `收到本地成图回执 ${jobId} -> ${parsed.imagePath}，开始压缩/精抠并回传云端…`);
          const args = ['complete', jobId, String(parsed.imagePath)];
          if (parsed.caption) args.push(String(parsed.caption));
          const out = await runCli(cfg, args, 120000);
          log('INFO', `回传云端成功 (${jobId}): ${out}`);
        }
      }
      if (activeJobId === jobId) {
        activeJobId = null;
        busyUntilMs = 0;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log('ERROR', `处理本地回执失败 (${jobId}): ${msg}`);
      if (/404|任务不存在/.test(msg)) {
        try {
          fs.rmSync(path.join(workRoot, jobId), { recursive: true, force: true });
        } catch {
          // ignore
        }
        if (activeJobId === jobId) {
          activeJobId = null;
          busyUntilMs = 0;
        }
      }
    } finally {
      processingResults.delete(jobId);
    }
  }
}

async function pollOnce(cfg, { dryRun = false } = {}) {
  let res;
  let lastErr = null;
  // 单次轮询内部先静默快速重试 1 次 + Connection: close，规避国内直连/代理偶发 10s 建连抖动与半开死连接
  for (let attempt = 1; attempt <= 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16000);
    try {
      res = await fetch(`${cfg.apiBase}/api/bridge/poll`, {
        method: 'GET',
        headers: {
          'X-Bridge-Token': cfg.bridgeToken,
          'X-Bridge-Host': os.hostname(),
          Connection: 'close',
          ...(dryRun ? { 'X-Bridge-DryRun': '1' } : {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      lastErr = null;
      break;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
  }
  if (lastErr || !res) {
    throw lastErr || new Error('poll failed');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`poll HTTP ${res.status}: ${data.error || 'unknown'}`);
  }

  if (dryRun) {
    log(
      'INFO',
      `dry-run poll ok: pending=${data.pendingCount}, running=${data.runningCount}, next=${data.nextJob?.id || 'none'}`
    );
    return data;
  }

  if ((data.runningCount || 0) === 0 && activeJobId) {
    activeJobId = null;
    busyUntilMs = 0;
  }

  if (!data.nextJob) return data;

  if (Date.now() < busyUntilMs || (data.runningCount || 0) > 0) {
    log('INFO', `已有任务正在绘制（running=${data.runningCount}），暂缓接单 ${data.nextJob.id}`);
    return data;
  }

  const job = data.nextJob;
  log('INFO', `发现待办任务 ${job.id} (${job.kind}: ${job.outfitName || job.garmentName || job.stylistPrompt || ''})，本机先认领并准备上下文…`);

  // Step 1: 由本机非沙盒守护进程先完成认领 + 下载全部衣服图/底照到 .tryon-work/<jobId>/
  let manifest;
  try {
    await runCli(cfg, ['pull', job.id], 60000);
    const manifestPath = path.join(cfg.workspaceDir, '.tryon-work', job.id, 'job.json');
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    log('ERROR', `本机拉单/下载图片失败 (${job.id}): ${reason}`);
    await runCli(cfg, ['fail', job.id, `本机拉取参考图失败：${reason.slice(0, 140)}`]).catch(() => {});
    return data;
  }

  // Step 2: 优先使用 tryon-job-cli.mjs 热生成的最新 mailboxPrompt（升级提示词永免重启守护进程）
  const prompt = manifest.mailboxPrompt || buildMailboxPrompt(manifest);
  activeJobId = job.id;
  busyUntilMs = Date.now() + DISPATCH_COOLDOWN_MS;

  try {
    const triggered = await triggerAntigravityConversation(job, prompt);
    log('INFO', `已通过 ${triggered.via} 唤起纯本地画图会话 ${job.id}: ${triggered.output}`);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    log('ERROR', `唤起 Antigravity 失败 (${job.id}): ${reason}`);
    activeJobId = null;
    busyUntilMs = 0;
    await runCli(cfg, ['fail', job.id, `本机唤起 Antigravity 失败：${reason.slice(0, 140)}`]).catch(() => {});
  }
  return data;
}

async function main() {
  const once = process.argv.includes('--once');
  const cfg = loadConfig();
  log(
    'INFO',
    `Atelier 云端画图桥接启动 [本地信箱模式] (config=${cfg.configPath}, interval=${cfg.pollIntervalSec}s, once=${once})`
  );

  if (once) {
    await pollOnce(cfg, { dryRun: true });
    return;
  }

  let consecutivePollFails = 0;

  const formatNetErr = (err) => {
    const base = err instanceof Error ? err.message : String(err);
    const code = err?.cause?.code || err?.code || '';
    return code ? `${base} (${code})` : base;
  };

  const scheduleNextPoll = () => {
    const baseMs = cfg.pollIntervalSec * 1000;
    const delayMs =
      consecutivePollFails === 0
        ? baseMs
        : consecutivePollFails === 1
          ? Math.max(baseMs, 30000)
          : 60000;
    setTimeout(tickPoll, delayMs);
  };

  const tickPoll = async () => {
    try {
      await pollOnce(cfg);
      if (consecutivePollFails >= 2) {
        log('INFO', `网络连接已恢复（此前连续异常 ${consecutivePollFails} 次），切回每 ${cfg.pollIntervalSec}s 正常轮询`);
      }
      consecutivePollFails = 0;
    } catch (err) {
      consecutivePollFails += 1;
      // 仅当连续失败 >= 2 次才输出告警日志，彻底过滤偶发网络抖动刷屏
      if (consecutivePollFails === 2 || (consecutivePollFails > 2 && consecutivePollFails % 5 === 0)) {
        const nextWaitSec = 60;
        log(
          'WARN',
          `轮询异常（连续第 ${consecutivePollFails} 次，将在 ${nextWaitSec}s 后退避重试）: ${formatNetErr(err)}`
        );
      }
    } finally {
      scheduleNextPoll();
    }
  };

  const tickMailbox = async () => {
    try {
      await scanLocalResults(cfg);
    } catch (err) {
      log('WARN', `扫描本地回执异常: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  await tickMailbox();
  setInterval(tickMailbox, 2000);
  await tickPoll();
}

main().catch((err) => {
  log('ERROR', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
