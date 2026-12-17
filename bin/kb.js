#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.js';
import { notifyUpdate } from '../src/updateCheck.js';
import { aiReminder } from '../src/aiReminder.js';
import { loadConfig } from '../src/kebelConfig.js';

const pkgPath = fileURLToPath(new URL('../package.json', import.meta.url));
const { version } = JSON.parse(readFileSync(pkgPath, 'utf8'));
const binPath = fileURLToPath(import.meta.url);

// The update notice goes to stderr: stdout stays clean for output other tools read.
const notifyOnStderr = ({ currentVersion }) => notifyUpdate({ currentVersion, write: (text) => process.stderr.write(text) });

// The reminder to connect three AIs reads this project's roles; on stderr too.
const remindOnStderr = async () => {
  const reminder = await aiReminder({ config: await loadConfig(process.cwd()) });
  if (reminder) process.stderr.write(`\n${reminder}\n\n`);
};

const exitCode = await runCli(process.argv.slice(2), {
  version,
  stdout: process.stdout,
  binPath,
  notifyUpdate: notifyOnStderr,
  remindAis: remindOnStderr,
});
// Never process.exit(): on Windows it crashed Node while the npm check's connection
// was still closing ("Assertion failed ... async.c"). Node ends by itself when idle.
process.exitCode = exitCode;
