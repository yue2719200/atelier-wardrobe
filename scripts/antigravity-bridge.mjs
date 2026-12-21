/**
 * Atelier 云端画图桥接守护进程（Antigravity Sidecar）
 * - 每 15 秒低功耗轮询 Cloudflare Worker `/api/bridge/poll`（空闲期 0 KV 写）
 * - 检测到待画任务（整套真实试穿大片 / 单件高定棚拍白底洗图）后自动认领并唤起 Antigravity 会话
 * - 支持 `--once` 单次检测验证模式
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOG_FILE = path.join(__dirname, 'bridge.log');
const MAX_LOG_BYTES = 512 * 1024;
const DISPATCH_COOLDOWN_MS = 6 * 60 * 1000; // 单任务最长串行等待 6 分钟，避免重入

let busyUntilMs = 0;
let activeJobId = null;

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
    // ignore log write errors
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

function buildAutonomousPrompt(job, workspaceDir) {
  const normalizedWs = workspaceDir.replace(/\\/g, '/');
  const titleHint =
    job.kind === 'garment_wash'
      ? `单件棚拍白底洗图（${job.garmentName || job.garmentId}）`
      : `整套 AI 真实试穿大片（${job.outfitName || job.outfitId || job.id}）`;

  return [
    `【无人值守预先授权 · Atelier 云端自动画图】`,
    `本任务已获主人预先授权全自动执行，严禁停在人工确认步，必须连续完成拉单、生图与回传云端。`,
    `任务 ID：${job.id}｜类型：${titleHint}`,
    `工作目录：${normalizedWs}`,
    ``,
    `请严格按以下 4 步连续执行：`,
    `1. 在工作目录直接运行命令（不要加 cd 或分号串联）：`,
    `   node scripts/tryon-job-cli.mjs pull ${job.id}`,
    `2. 查看上一步输出（或读取 ${normalizedWs}/.tryon-work/${job.id}/job.json）获取 downloadedFiles 中每张衣物/本人参考图的本地路径与 suggestedPrompt。`,
    `   - 请用 read_file 查看下载好的衣物参考图（以及可选的本人参考照），准确提取衣服真实颜色、面料质感、版型轮廓、领口/袖口/图案与品牌标志细节。`,
    `3. 调用内置 image-generator 子智能体（invoke_subagent，TypeName="image-generator"）绘制高清图片：`,
    `   - 将 suggestedPrompt 与你刚才看图提取的真实细节融合为极其精准的英文视觉提示词，严格还原每一件单品（不可擅自更换衣服颜色或版型）。`,
    `   - ${job.kind === 'garment_wash' ? '注意本次是单件棚拍洗图：必须生成纯白背景 (#FFFFFF)、无衣架无人体的 3D 隐形模特（Ghost Mannequin）棚拍单品图，居中留白，无任何文字水印。' : '注意本次是整套真实试穿大片：必须生成真实人体自然穿着、布料贴合与自然褶皱的杂志级写实人像大片，无任何文字水印。'}`,
    `   - 等待 image-generator 返回生成的本地图片绝对路径。`,
    `4. 拿到生成图片路径后，立刻在工作目录直接运行命令把成图压缩/抠图并自动写回 Cloudflare KV：`,
    `   node scripts/tryon-job-cli.mjs complete ${job.id} "<image-generator返回的绝对路径>"`,
    `   - 若生图或任一步骤失败，必须运行：node scripts/tryon-job-cli.mjs fail ${job.id} "<简明失败原因>"`,
    `5. 完成后输出一句中文简报即可（无需改代码或写 context 日志）。`,
  ].join('\n');
}

async function triggerAntigravityConversation(job, prompt) {
  // 方案 1（优先）：官方 Sidecar 注入的 ANTIGRAVITY_AGENTAPI_EXE，自动继承 sidecar.json agent_permissions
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
          resolve({ via: 'agentapi', output: out.trim().slice(0, 240) });
        } else {
          reject(new Error(`agentapi exited ${code}: ${(err || out).trim().slice(0, 300)}`));
        }
      });
    });
  }

  // 方案 2（降级）：官方 ConversationService Connect HTTP+JSON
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
    return { via: 'ConversationService', output: text.slice(0, 240) };
  }

  throw new Error(
    '未检测到 ANTIGRAVITY_AGENTAPI_EXE 或 ANTIGRAVITY_LS_ADDRESS，请在 Antigravity Automations 面板中启用本 Sidecar。'
  );
}

async function pollOnce(cfg, { dryRun = false } = {}) {
  const res = await fetch(`${cfg.apiBase}/api/bridge/poll`, {
    method: 'GET',
    headers: {
      'X-Bridge-Token': cfg.bridgeToken,
      'X-Bridge-Host': os.hostname(),
    },
  });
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

  // 若云端已无 running 任务，释放本地忙碌锁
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
  log('INFO', `发现待画任务 ${job.id} (${job.kind}: ${job.outfitName || job.garmentName || ''})，立即认领…`);

  // 先在云端认领锁定为 running，防止重复触发
  const claimRes = await fetch(
    `${cfg.apiBase}/api/bridge/jobs/${encodeURIComponent(job.id)}/claim`,
    {
      method: 'POST',
      headers: {
        'X-Bridge-Token': cfg.bridgeToken,
        'X-Bridge-Host': os.hostname(),
      },
    }
  );
  if (!claimRes.ok) {
    const errBody = await claimRes.text().catch(() => '');
    log('WARN', `认领任务 ${job.id} 失败 (${claimRes.status}): ${errBody.slice(0, 200)}`);
    return data;
  }

  const prompt = buildAutonomousPrompt(job, cfg.workspaceDir);
  activeJobId = job.id;
  busyUntilMs = Date.now() + DISPATCH_COOLDOWN_MS;

  try {
    const triggered = await triggerAntigravityConversation(job, prompt);
    log('INFO', `已通过 ${triggered.via} 唤起 Antigravity 绘制 ${job.id}: ${triggered.output}`);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    log('ERROR', `唤起 Antigravity 失败 (${job.id}): ${reason}`);
    activeJobId = null;
    busyUntilMs = 0;
    await fetch(`${cfg.apiBase}/api/bridge/jobs/${encodeURIComponent(job.id)}/fail`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bridge-Token': cfg.bridgeToken,
        'X-Bridge-Host': os.hostname(),
      },
      body: JSON.stringify({ error: `本机唤起 Antigravity 失败：${reason.slice(0, 160)}` }),
    }).catch(() => {});
  }
  return data;
}

async function main() {
  const once = process.argv.includes('--once');
  const cfg = loadConfig();
  log(
    'INFO',
    `Atelier 云端画图桥接启动 (config=${cfg.configPath}, interval=${cfg.pollIntervalSec}s, once=${once})`
  );

  if (once) {
    await pollOnce(cfg, { dryRun: true });
    return;
  }

  const tick = async () => {
    try {
      await pollOnce(cfg);
    } catch (err) {
      log('WARN', `轮询异常: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  await tick();
  setInterval(tick, cfg.pollIntervalSec * 1000);
}

main().catch((err) => {
  log('ERROR', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
