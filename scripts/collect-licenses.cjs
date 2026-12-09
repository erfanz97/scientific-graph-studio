const { existsSync, readFileSync, readdirSync, writeFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');

const desktop = resolve(__dirname, '../apps/desktop');
const bundled = [
  '@radix-ui/react-dialog', '@radix-ui/react-menubar', '@tanstack/react-table', '@tanstack/react-virtual',
  'jszip', 'lucide-react', 'prismjs', 'react', 'react-dom', 'tailwindcss', 'zod', 'zustand',
];
const seen = new Set();
const notices = [];

function manifest(name, start) {
  let directory = start;
  while (true) {
    const candidate = join(directory, 'node_modules', name, 'package.json');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(directory);
    if (parent === directory) throw new Error('Cannot locate bundled dependency ' + name);
    directory = parent;
  }
}

function collect(name, start) {
  const file = manifest(name, start);
  if (seen.has(file)) return;
  seen.add(file);
  const folder = dirname(file);
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  const texts = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^(license|licence|copying|notice)([._-].*)?$/i.test(entry.name))
    .map((entry) => entry.name + '\n' + readFileSync(join(folder, entry.name), 'utf8').trim());
  notices.push({ name, content: [name + ' ' + pkg.version + ' · ' + (pkg.license || 'See package metadata'), ...texts].join('\n\n') });
  for (const dependency of Object.keys(pkg.dependencies ?? {})) collect(dependency, folder);
}

for (const name of bundled) collect(name, desktop);
notices.sort((a, b) => a.name.localeCompare(b.name, 'en'));
writeFileSync(join(desktop, 'out', 'third-party-licenses.txt'), notices.map((notice) => notice.content).join('\n\n' + '-'.repeat(60) + '\n\n') + '\n');
