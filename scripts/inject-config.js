// Netlify build step: copies public/ to dist/ and fills in the public app ID and
// Embedded Signup config ID in onboard.html (the source file keeps its placeholders).
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'public');
const out = path.join(__dirname, '..', 'dist');
fs.mkdirSync(out, { recursive: true });
for (const name of fs.readdirSync(src)) {
  if (!name.endsWith('.html')) {
    fs.copyFileSync(path.join(src, name), path.join(out, name)); // images: copy untouched
    continue;
  }
  let content = fs.readFileSync(path.join(src, name), 'utf8');
  content = content
    .replace('__META_APP_ID__', process.env.META_APP_ID || '')
    .replace('__META_ES_CONFIG_ID__', process.env.META_ES_CONFIG_ID || '');
  fs.writeFileSync(path.join(out, name), content);
}
console.log('dist built; app id set:', Boolean(process.env.META_APP_ID), 'config id set:', Boolean(process.env.META_ES_CONFIG_ID));
