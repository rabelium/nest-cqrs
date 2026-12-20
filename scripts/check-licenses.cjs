// Apply the repository's dependency review policy to the installed workspace.
const fs = require('node:fs');
const groups = JSON.parse(fs.readFileSync(0, 'utf8'));
const allowed = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC']);
// Preserve only the exact existing exceptions from the initial lockfile.
const baseline = new Set([
  'BlueOak-1.0.0 @isaacs/nonrecursive-glob-match@1.1.9',
  'BlueOak-1.0.0 minimatch@11.0.19',
  '0BSD tslib@2.8.1',
  '0BSD tslib@2.9.1',
  'Unlicense tweetnacl@1.0.3',
]);

let count = 0;
for (const [license, dependencies] of Object.entries(groups)) {
  for (const { name, versions } of dependencies) {
    for (const version of versions) {
      count++;
      const entry = `${license} ${name}@${version}`;
      if (!allowed.has(license) && !baseline.has(entry)) {
        console.error('License review required for', entry);
        process.exitCode = 1;
      }
    }
  }
}
if (!count) throw new Error('Empty license inventory');
console.log('Checked dependency versions:', count);
