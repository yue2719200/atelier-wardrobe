/**
 * 公开仓库严格脱敏门禁脚本
 * 检查：
 * 1. 禁止存在私有/运行时目录或敏感文件（AGENTS.md, .dev.vars, .wrangler, 私有脚本等）
 * 2. wrangler.jsonc 必须使用占位符 KV ID，不能包含 32 位真实十六进制 KV ID
 * 3. 全量文本文件扫描：禁止包含个人 workers.dev 实例域名、本机绝对路径、个人邮箱、真实密钥/Token
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

const FORBIDDEN_FILES = [
  'AGENTS.md',
  '.dev.vars',
  '.wrangler',
  '一键部署更新.cmd',
  'bridge.config.json',
  '.bridge.env',
  '.tryon-work',
];

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', '.wrangler']);
const TEXT_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.jsonc',
  '.css',
  '.html',
  '.md',
  '.svg',
  '.webmanifest',
  '.txt',
  '.yml',
  '.yaml',
]);

const FORBIDDEN_PATTERNS = [
  { name: 'Cloudflare workers.dev instance URL', regex: /https?:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/i },
  { name: 'Windows user profile path', regex: /[A-Za-z]:\\Users\\[^\\\s"']+/ },
  { name: 'macOS user profile path', regex: /\/Users\/[a-zA-Z0-9._-]+\// },
  { name: 'Personal email address', regex: /[a-zA-Z0-9._%+-]+@(?:gmail|qq|163|126|outlook|hotmail|icloud)\.com/i },
  { name: 'Live OpenAI/API key', regex: /\bsk-[A-Za-z0-9]{16,}\b/ },
  { name: 'GitHub personal access token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { name: 'Google API key', regex: /\bAIza[0-9A-Za-z_-]{20,}\b/ },
  { name: 'Atelier bridge token', regex: /\batb_[0-9a-f]{32,}\b/i },
  { name: 'Private key block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

const violations = [];

for (const rel of FORBIDDEN_FILES) {
  if (fs.existsSync(path.join(ROOT, rel))) {
    violations.push(`Forbidden private file present: ${rel}`);
  }
}

// 校验 wrangler.jsonc 必须为占位符
const wranglerPath = path.join(ROOT, 'wrangler.jsonc');
if (fs.existsSync(wranglerPath)) {
  const wranglerText = fs.readFileSync(wranglerPath, 'utf8');
  if (/"id"\s*:\s*"[0-9a-f]{32}"/i.test(wranglerText)) {
    violations.push('wrangler.jsonc contains a real 32-char hex Cloudflare KV namespace ID!');
  }
  if (!wranglerText.includes('REPLACE_WITH_YOUR_KV_NAMESPACE_ID')) {
    violations.push('wrangler.jsonc should keep REPLACE_WITH_YOUR_KV_NAMESPACE_ID placeholder.');
  }
}

function walk(dir) {
  let scanned = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanned += walk(full);
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      const rel = path.relative(ROOT, full).replace(/\\/g, '/');
      if (!TEXT_EXTS.has(ext) && entry.name !== 'LICENSE' && entry.name !== '.gitignore') continue;
      if (rel === 'scripts/check-public.mjs') continue;
      scanned++;
      const text = fs.readFileSync(full, 'utf8');
      for (const rule of FORBIDDEN_PATTERNS) {
        const m = text.match(rule.regex);
        if (m) {
          violations.push(`${rel}: matched [${rule.name}] -> ${m[0]}`);
        }
      }
    }
  }
  return scanned;
}

const totalFiles = walk(ROOT);

if (violations.length > 0) {
  console.error(`\n[FAIL] Public sanitization check failed (${violations.length} issue(s) across ${totalFiles} files):`);
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log(`[PASS] Public sanitization check passed: ${totalFiles} files scanned, 0 leaks found.`);
