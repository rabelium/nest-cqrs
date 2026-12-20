// TypeScript resolves ./protocol through rootDirs. Ship that same contract and
// namespace validator next to the adapter so it can load without a registry core.
const { copyFileSync } = require('node:fs');
const { join } = require('node:path');
for (const file of ['protocol.js', 'protocol.d.ts']) {
  copyFileSync(join(__dirname, '../packages/core/dist', file), join('dist', file));
}
