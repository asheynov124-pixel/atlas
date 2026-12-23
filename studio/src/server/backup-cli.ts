import { restoreBackup, runBackup, backupDir } from './backup.js';
import path from 'node:path';

/** Used by deploy/macos/backup.sh and restore.sh. */
const [cmd, file] = process.argv.slice(2);
try {
  if (cmd === 'backup') {
    console.log(path.join(backupDir(), (await runBackup()).name));
  } else if (cmd === 'restore' && file) {
    const { previous } = await restoreBackup(file);
    console.log(`Restored. The data it replaced is in ${previous}`);
  } else {
    console.error('Usage: backup-cli backup | restore <file>');
    process.exitCode = 1;
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
