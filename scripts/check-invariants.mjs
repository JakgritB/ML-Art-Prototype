#!/usr/bin/env node
/**
 * Deterministic mechanical invariant checker for Puppydoo Puppa.
 * Enforces hard repo rules from ADR-0001, ADR-0003, and GLOSSARY.md in <100ms.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];

const EMOJI_REGEX =
  /(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|(?:(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\p{Emoji_Modifier})?(?:\u200D(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F?)(?:\p{Emoji_Modifier})?)*))/gu;

function walkFiles(dir, predicate, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      walkFiles(full, predicate, results);
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

function rel(filePath) {
  return path.relative(ROOT, filePath).replace(/\\/g, '/');
}

// 1. Unique sequential ADR numbers in docs/adr/
const adrDir = path.join(ROOT, 'docs', 'adr');
if (fs.existsSync(adrDir)) {
  const seenNumbers = new Map();
  for (const file of fs.readdirSync(adrDir).filter((f) => f.endsWith('.md'))) {
    const match = /^(\d{4})-/.exec(file);
    if (!match) {
      errors.push(
        `docs/adr/${file}: ADR filename must start with 4-digit number (e.g. 0004-...)`
      );
      continue;
    }
    const num = match[1];
    if (seenNumbers.has(num)) {
      errors.push(
        `docs/adr/${file}: duplicate ADR number ${num} (already used by ${seenNumbers.get(num)})`
      );
    } else {
      seenNumbers.set(num, file);
    }
  }
}

// 2. Scan non-test source files under src/
const srcFiles = walkFiles(
  path.join(ROOT, 'src'),
  (f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f)
);

for (const file of srcFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split(/\r?\n/);
  const r = rel(file);

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    const trimmed = line.trim();
    const isComment =
      trimmed.startsWith('//') ||
      trimmed.startsWith('*') ||
      trimmed.startsWith('/*');

    // 2a. Zero ctx.shadowBlur assignments (ADR-0001)
    if (!isComment && /\.shadowBlur\s*=/.test(line)) {
      errors.push(
        `${r}:${lineNo}: banned ctx.shadowBlur assignment (use pre-rendered glow sprites per ADR-0001)`
      );
    }

    // 2b. Zero selfie_multiclass usage (iOS Safari WebGL bug #6142)
    if (
      !isComment &&
      !r.endsWith('src/lib/vision/mediapipe.ts') &&
      /selfie_multiclass/.test(line)
    ) {
      errors.push(
        `${r}:${lineNo}: banned selfie_multiclass model (use selfie_segmenter_landscape per ADR-0001)`
      );
    }

    // 2c. Zero deprecated projectorCalibrationExtras prop (GLOSSARY.md)
    if (!isComment && /projectorCalibrationExtras/.test(line)) {
      errors.push(
        `${r}:${lineNo}: deprecated projectorCalibrationExtras prop (use settingsExtras per GLOSSARY.md)`
      );
    }

    // 2d. Zero WebKit-culling anti-patterns on <video> elements (ADR-0003)
    if (
      /<video\b/.test(line) &&
      /(-left-\[9999px\]|\bopacity-0\b|\binvisible\b)/.test(line)
    ) {
      errors.push(
        `${r}:${lineNo}: <video> uses WebKit-culling class (use HIDDEN_CAMERA_VIDEO_CLASS per ADR-0003)`
      );
    }

    // 2e. Zero emojis anywhere in non-test src/
    if (!r.endsWith('src/lib/emoji.ts')) {
      const emojiMatches = line.match(EMOJI_REGEX);
      if (emojiMatches && emojiMatches.length > 0) {
        errors.push(
          `${r}:${lineNo}: banned emoji found (${emojiMatches.join(', ')})`
        );
      }
    }

    // 2f. Zero user-facing "Stage Lab" brand string in UI literals (GLOSSARY.md)
    if (!isComment && /['"`][^'"`]*Stage Lab[^'"`]*['"`]/.test(line)) {
      errors.push(
        `${r}:${lineNo}: outdated "Stage Lab" UI string (use "Puppydoo Puppa" per GLOSSARY.md)`
      );
    }
  });
}

// 3. Test-speed & environment invariants (Vitest + Playwright)
const componentTests = walkFiles(path.join(ROOT, 'src', 'components'), (f) =>
  /\.test\.tsx$/.test(f)
);
for (const file of componentTests) {
  const firstLine =
    fs.readFileSync(file, 'utf8').split(/\r?\n/, 1)[0]?.trim() ?? '';
  if (firstLine !== '// @vitest-environment jsdom') {
    errors.push(
      `${rel(file)}:1: component tests must declare "// @vitest-environment jsdom" on line 1 (default Vitest env is node)`
    );
  }
}

const libTests = walkFiles(path.join(ROOT, 'src', 'lib'), (f) =>
  /\.test\.ts$/.test(f)
);
for (const file of libTests) {
  const content = fs.readFileSync(file, 'utf8');
  if (/@vitest-environment\s+(jsdom|happy-dom)/.test(content)) {
    errors.push(
      `${rel(file)}: pure logic tests under src/lib must run in node environment (keep DOM tests in src/components/**/*.test.tsx)`
    );
  }
}

const vitestConfigPath = path.join(ROOT, 'vitest.config.mts');
if (fs.existsSync(vitestConfigPath)) {
  const vitestConfig = fs.readFileSync(vitestConfigPath, 'utf8');
  if (!/pool:\s*['"]vmThreads['"]/.test(vitestConfig)) {
    errors.push(
      `vitest.config.mts: keep pool: 'vmThreads' for fast unit test execution`
    );
  }
  if (!/environment:\s*['"]node['"]/.test(vitestConfig)) {
    errors.push(
      `vitest.config.mts: keep default environment: 'node' so src/lib tests skip jsdom startup`
    );
  }
}

const playwrightConfigPath = path.join(ROOT, 'playwright.config.ts');
if (fs.existsSync(playwrightConfigPath)) {
  const pwConfig = fs.readFileSync(playwrightConfigPath, 'utf8');
  if (!/next build/.test(pwConfig) || !/next start/.test(pwConfig)) {
    errors.push(
      `playwright.config.ts: default webServer must use production build (next build && next start), not unconditional next dev`
    );
  }
  if (
    /--use-angle=swiftshader/.test(pwConfig) &&
    !/useSwiftShader|process\.env\.CI/.test(pwConfig)
  ) {
    errors.push(
      `playwright.config.ts: gate --use-angle=swiftshader behind CI/env guard so local runs stay fast`
    );
  }
}

if (errors.length > 0) {
  console.error(`Invariant check failed with ${errors.length} issue(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `check:invariants OK (${srcFiles.length} source files, ${componentTests.length + libTests.length} test files + ADRs verified)`
);
