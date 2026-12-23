// Snapshots the hosted workspace into data/hosted-backup (Git-ignored), where the
// host's site backup picks it up. Restore: stop the app, copy it over the data folder.
import { chmodSync, copyFileSync, linkSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const source = resolve(process.env.BEATDESIGN_DATA_DIR || join(homedir(), 'beatdesign-data'));
const target = resolve('data/hosted-backup');
const next = `${target}.next`;

rmSync(next, { recursive: true, force: true });
mkdirSync(next, { recursive: true, mode: 0o700 });

// Database first: every file it references was written before this point.
const live = new DatabaseSync(join(source, 'local.db'), { readOnly: true, timeout: 10_000 });
live.prepare('VACUUM INTO ?').run(join(next, 'local.db'));
live.close();
const copy = new DatabaseSync(join(next, 'local.db'), { readOnly: true });
const { integrity_check: check } = copy.prepare('PRAGMA integrity_check').get();
const { n: projects } = copy.prepare('SELECT count(*) AS n FROM project').get();
copy.close();
if (check !== 'ok') throw new Error(`Snapshot failed its integrity check: ${check}`);

let files = 0;
for (const entry of readdirSync(source, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || /^local\.db(-shm|-wal)?$/.test(entry.name)) continue;
  const from = join(entry.parentPath, entry.name);
  const to = join(next, from.slice(source.length + 1));
  mkdirSync(dirname(to), { recursive: true });
  if (entry.name.startsWith('.')) {
    copyFileSync(from, to);
    chmodSync(to, 0o600);
  } else {
    // Media is write-once, so a hard link avoids doubling disk use.
    try {
      linkSync(from, to);
    } catch {
      copyFileSync(from, to);
    }
  }
  files += 1;
}

rmSync(target, { recursive: true, force: true });
renameSync(next, target);
console.log(`${new Date().toISOString()} backup ok: ${projects} projects, ${files} files`);
