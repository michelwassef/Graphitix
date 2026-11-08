'use strict';

const { execFileSync } = require('node:child_process');

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
const forbidden = tracked.filter(file => /\.(?:prism|pzfx|pzf)$/i.test(file));

if (forbidden.length) {
  console.error(`Tracked native Prism files are forbidden (${forbidden.length}):`);
  forbidden.forEach(file => console.error(`- ${file}`));
  process.exitCode = 1;
} else {
  console.log('No native Prism files are tracked.');
}
