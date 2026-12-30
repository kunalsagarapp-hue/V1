import {
  createBackupSnapshot,
  restoreBackupSafely,
  verifyBackupSnapshot,
} from '../server/services/backupService.ts';

function usage(): void {
  console.log(
    [
      'Usage:',
      '  npx tsx scripts/backup-restore.ts backup [--redact] [--store <path>] [--out <path>]',
      '  npx tsx scripts/backup-restore.ts verify <backup-file>',
      '  npx tsx scripts/backup-restore.ts restore <backup-file> [--store <path>] [--mode merge|overwrite]',
    ].join('\n')
  );
}

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  if (!command) {
    usage();
    process.exitCode = 1;
    return;
  }

  if (command === 'backup') {
    const result = createBackupSnapshot({
      storePath: getFlagValue(rest, '--store'),
      outputPath: getFlagValue(rest, '--out'),
      redactSecrets: rest.includes('--redact'),
    });
    console.log(JSON.stringify({ ok: true, ...result }, null, 2));
    return;
  }

  if (command === 'verify') {
    const backupPath = rest[0];
    if (!backupPath) {
      usage();
      process.exitCode = 1;
      return;
    }
    const result = verifyBackupSnapshot(backupPath);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
    return;
  }

  if (command === 'restore') {
    const backupPath = rest[0];
    if (!backupPath) {
      usage();
      process.exitCode = 1;
      return;
    }
    const rawMode = getFlagValue(rest, '--mode');
    const mode = rawMode === 'overwrite' ? 'overwrite' : 'merge';
    const result = restoreBackupSafely(backupPath, {
      targetStorePath: getFlagValue(rest, '--store'),
      mode,
    });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
    return;
  }

  usage();
  process.exitCode = 1;
}

main();
