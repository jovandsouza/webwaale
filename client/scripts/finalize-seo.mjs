/**
 * Replaces the %VITE_SITE_URL% placeholder in static files that Vite copies
 * from public/ verbatim (robots.txt, sitemap.xml). index.html is already
 * templated by Vite itself.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const siteUrl = (process.env.VITE_SITE_URL || 'https://webwaale.in').replace(/\/+$/, '');

for (const file of ['robots.txt', 'sitemap.xml']) {
  const filePath = path.join(distDir, file);
  if (!existsSync(filePath)) {
    console.warn(`[seo] ${file} not found in dist — skipping.`);
    continue;
  }
  const content = readFileSync(filePath, 'utf8');
  writeFileSync(filePath, content.replaceAll('%VITE_SITE_URL%', siteUrl), 'utf8');
  console.log(`[seo] ${file} → ${siteUrl}`);
}
