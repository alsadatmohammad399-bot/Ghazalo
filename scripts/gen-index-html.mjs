// Embeds the built SPA shell into the API bundle so /menu/:slug can be served
// with per-shop meta/OG/JSON-LD injected server-side (SEO for crawlers without JS).
import { readFileSync, writeFileSync } from 'node:fs';
const html = readFileSync('dist/index.html', 'utf8');
writeFileSync('api/indexHtml.ts', 'export default ' + JSON.stringify(html) + ';\n');
console.log('api/indexHtml.ts written', html.length, 'chars');
