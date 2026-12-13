// Firefly Hollow — entrypoint for the make.fun "best maze game" bounty (Node 22+, stdlib only).
//
// The deliverable is the static game in game/ (offline, keyboard + mouse, no network) plus the
// screenshots in screenshots/. This program stages both into the output directory (/output in the
// grader, MAKEFUN_OUTPUT_DIR elsewhere) and asks the vendored make.fun library to summarise the
// result as dossier.json for the judge.
//
//   node serve.ts                                   play it locally
//   MAKEFUN_OUTPUT_DIR=out node main.ts             stage + write out/dossier.json

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps, mirrored so a local run refuses exactly what the grader would refuse:
// dossier text budget, at most 4 screenshots of 256 KiB, and the game/ tree limits.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function stage(): void {
  mkdirSync(outDir, { recursive: true });
  cpSync(join(root, 'game'), join(outDir, 'game'), { recursive: true });
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });
  const shots = join(root, 'screenshots');
  if (existsSync(shots)) cpSync(shots, join(outDir, 'screenshots'), { recursive: true });
}

/**
 * Pre-flight the staged tree against the caps buildDossier enforces, so a refusal is reported
 * with every offending path at once instead of only the first one the library trips over.
 * Reads directory listings and file sizes only; returns one line per problem found.
 */
function refusalLines(dir: string): string[] {
  const problems: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  const shots = existsSync(shotsDir)
    ? readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort()
    : [];
  if (shots.length === 0) problems.push('screenshots/ holds no image (the first by name is the cover)');
  if (shots.length > CAPS.screenshots.max) {
    problems.push(`screenshots/ has ${shots.length} files (max ${CAPS.screenshots.max}): ${shots.join(', ')}`);
  }
  for (const name of shots) {
    const bytes = statSync(join(shotsDir, name)).size;
    if (bytes > CAPS.screenshots.max_bytes) {
      problems.push(`screenshots/${name} is ${bytes.toLocaleString('en-US')} bytes (max ${CAPS.screenshots.max_bytes.toLocaleString('en-US')})`);
    }
    if (!/\.(png|jpe?g)$/i.test(name)) problems.push(`screenshots/${name} is not a PNG or JPEG name`);
  }

  let entries = 0;
  let totalBytes = 0;
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(dir, 'game', rel), { withFileTypes: true })) {
      entries++;
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (Buffer.byteLength(child) > CAPS.game_path_max_bytes) {
        problems.push(`game/${child} is a path over ${CAPS.game_path_max_bytes} bytes`);
      }
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) totalBytes += statSync(join(dir, 'game', child)).size;
      else problems.push(`game/${child} is a link or special file (plain files only)`);
    }
  };
  if (!existsSync(join(dir, 'game', 'index.html'))) problems.push('game/index.html is missing');
  else walk('');
  if (entries > CAPS.game_max_files) problems.push(`game/ has ${entries} files and directories (max ${CAPS.game_max_files})`);
  if (totalBytes > CAPS.game_max_bytes) problems.push(`game/ files come to ${totalBytes.toLocaleString('en-US')} bytes (max ${CAPS.game_max_bytes.toLocaleString('en-US')})`);
  return problems;
}

stage();
try {
  writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, CAPS));
  console.log(`Firefly Hollow staged to ${outDir} (dossier.json written)`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // The grader keeps a run's output from you, so this local report is where refusals get read.
  const problems = refusalLines(outDir);
  console.error(`main.ts: no dossier.json written: buildDossier refuses this entry (${err.message})`);
  for (const line of problems) console.error(`  dossier: ${line}`);
  process.exitCode = 1;
}
