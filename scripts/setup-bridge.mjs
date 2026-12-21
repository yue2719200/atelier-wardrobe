/**
 * Atelier 本机 Antigravity 桥接一键初始化脚本
 * 作用：
 *   1. 生成高熵随机 Bridge Token (`atb_<48hex>`)，仅把 SHA-256 哈希写入远程 Cloudflare KV (`sys:bridge`)
 *   2. 将本地明文配置写入 `~/.gemini/config/sidecars/atelier-tryon-bridge/bridge.config.json`（永不进 git）
 * 用法：
 *   node scripts/setup-bridge.mjs --api-base https://your-worker.workers.dev --kv-id <KV_ID>
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--api-base') out.apiBase = argv[++i];
    else if (argv[i] === '--kv-id') out.kvId = argv[++i];
    else if (argv[i] === '--token') out.token = argv[++i];
  }
  return out;
}

function readKvIdFromWrangler() {
  const p = path.join(process.cwd(), 'wrangler.jsonc');
  if (!fs.existsSync(p)) return '';
  const text = fs.readFileSync(p, 'utf8');
  const m = text.match(/"id"\s*:\s*"([0-9a-f]{32})"/i);
  return m ? m[1] : '';
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const apiBase = String(args.apiBase || process.env.ATELIER_API_BASE || '').trim().replace(/\/+$/, '');
  const kvId = String(args.kvId || readKvIdFromWrangler()).trim();

  if (!apiBase) {
    console.error('请通过 --api-base 指定你的 Cloudflare Worker 网址');
    process.exit(1);
  }
  if (!kvId) {
    console.error('未找到 32 位 KV namespace ID，请通过 --kv-id 指定或配置 wrangler.jsonc');
    process.exit(1);
  }

  const token = args.token || `atb_${crypto.randomBytes(24).toString('hex')}`;
  const tokenHashHex = crypto.createHash('sha256').update(token).digest('hex');
  const nowIso = new Date().toISOString();
  const kvPayload = JSON.stringify({
    tokenHashHex,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const tmpPayloadPath = path.join(os.tmpdir(), `atelier-bridge-kv-${Date.now()}.json`);
  fs.writeFileSync(tmpPayloadPath, kvPayload, 'utf8');
  try {
    const cmd = process.platform === 'win32' ? 'cmd.exe' : 'npx';
    const cmdArgs =
      process.platform === 'win32'
        ? [
            '/c',
            'npx.cmd',
            'wrangler@4',
            'kv',
            'key',
            'put',
            '--remote',
            '--namespace-id',
            kvId,
            'sys:bridge',
            '--path',
            tmpPayloadPath,
          ]
        : [
            'wrangler@4',
            'kv',
            'key',
            'put',
            '--remote',
            '--namespace-id',
            kvId,
            'sys:bridge',
            '--path',
            tmpPayloadPath,
          ];
    execFileSync(cmd, cmdArgs, { stdio: 'inherit', shell: false });
  } finally {
    fs.rmSync(tmpPayloadPath, { force: true });
  }

  const sidecarDir = path.join(os.homedir(), '.gemini', 'config', 'sidecars', 'atelier-tryon-bridge');
  fs.mkdirSync(sidecarDir, { recursive: true });
  const configPath = path.join(sidecarDir, 'bridge.config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify(
      {
        apiBase,
        bridgeToken: token,
        workspaceDir: process.cwd(),
        pollIntervalSec: 15,
      },
      null,
      2
    ),
    { encoding: 'utf8', mode: 0o600 }
  );

  console.log(`\n[OK] 云端 sys:bridge 哈希已写入 KV，且本机配置已保存（未输出明文令牌）：${configPath}`);
}

main();
