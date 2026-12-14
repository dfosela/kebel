#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.js';
import { notifyUpdate } from '../src/updateCheck.js';

const pkgPath = fileURLToPath(new URL('../package.json', import.meta.url));
const { version } = JSON.parse(readFileSync(pkgPath, 'utf8'));
const binPath = fileURLToPath(import.meta.url);

// The update notice goes to stderr: stdout stays clean for output other tools read.
const notifyOnStderr = ({ currentVersion }) => notifyUpdate({ currentVersion, write: (text) => process.stderr.write(text) });

const exitCode = await runCli(process.argv.slice(2), {
  version,
  stdout: process.stdout,
  binPath,
  notifyUpdate: notifyOnStderr,
});
process.exit(exitCode);
