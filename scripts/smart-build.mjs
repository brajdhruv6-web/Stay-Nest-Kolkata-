import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const HASH_FILE = join(ROOT, '.next', '.build-source-hash');
const STANDALONE_SERVER = join(ROOT, '.next', 'standalone', 'server.js');
const BUILD_ID_FILE = join(ROOT, '.next', 'BUILD_ID');
const STATIC_DIR = join(ROOT, '.next', 'static');

const CONFIG_FILES = [
  'package.json',
  'next.config.ts',
  'next.config.mjs',
  'next.config.js',
  'tailwind.config.ts',
  'postcss.config.mjs',
  'tsconfig.json',
  'firebase-applet-config.json',
  'metadata.json',
];

const SOURCE_DIRS = ['src', 'public'];

function collectFiles(dirPath, out) {
  if (!existsSync(dirPath)) return;
  const entries = readdirSync(dirPath, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = join(dirPath, entry.name);
    const relPath = relative(ROOT, full).replace(/\\/g, '/');
    if (relPath === 'public/videos') continue;
    if (entry.isDirectory()) {
      collectFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
}

function computeSourceHash() {
  const hash = createHash('sha256');
  const files = [];

  for (const cfg of CONFIG_FILES) {
    const full = join(ROOT, cfg);
    if (existsSync(full) && statSync(full).isFile()) {
      files.push(full);
    }
  }

  for (const dir of SOURCE_DIRS) {
    collectFiles(join(ROOT, dir), files);
  }

  for (const file of files) {
    const rel = relative(ROOT, file);
    hash.update(`FILE:${rel}\n`);
    hash.update(readFileSync(file));
    hash.update('\n');
  }

  return hash.digest('hex');
}

const currentHash = computeSourceHash();
const forceRebuild = process.env.FORCE_REBUILD === '1' || process.argv.includes('--force');

const hasValidBuild =
  existsSync(STANDALONE_SERVER) &&
  existsSync(BUILD_ID_FILE) &&
  existsSync(STATIC_DIR) &&
  existsSync(HASH_FILE);

if (!forceRebuild && hasValidBuild) {
  const savedHash = readFileSync(HASH_FILE, 'utf8').trim();
  if (savedHash === currentHash) {
    console.log(`✓ Production build is already up-to-date (${currentHash.slice(0, 12)})`);
    process.exit(0);
  }
}

if (existsSync(HASH_FILE)) {
  try {
    unlinkSync(HASH_FILE);
  } catch {
    // ignore cleanup error
  }
}

const nextBin = join(ROOT, 'node_modules', '.bin', 'next');
const result = spawnSync(nextBin, ['build'], {
  cwd: ROOT,
  stdio: 'inherit',
  env: {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: '1',
    NODE_ENV: 'production',
  },
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

if (!existsSync(STANDALONE_SERVER)) {
  console.error('Expected standalone server output was not generated at .next/standalone/server.js');
  process.exit(1);
}

writeFileSync(HASH_FILE, `${currentHash}\n`, 'utf8');
console.log(`✓ Verified standalone build hash (${currentHash.slice(0, 12)})`);
