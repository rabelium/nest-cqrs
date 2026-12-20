const { rmSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '..');
const packages = readdirSync(join(root, 'packages'), { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name);
const name = process.argv[2];
if (name && !packages.includes(name)) throw new Error('Unknown package');
function clean(folder) {
  rmSync(join(root, folder, 'dist'), { recursive: true, force: true });
}
for (const entry of name ? [name] : packages) clean(join('packages', entry));
if (!name) clean('examples');
