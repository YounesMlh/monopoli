#!/usr/bin/env node
/* Builds monopoly-standalone.html — one portable file with every CSS file, JS file, font and icon inlined.
   Usage: node build-standalone.js  (then share or copy that single HTML file anywhere and open it offline). */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'monopoly-standalone.html');

const MIME = {
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp'
};

function dataUri(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  const mime = MIME[ext] || 'application/octet-stream';
  return 'data:' + mime + ';base64,' + fs.readFileSync(absPath).toString('base64');
}

function inlineCss(href) {
  const cssPath = path.join(ROOT, href);
  let css = fs.readFileSync(cssPath, 'utf8');
  css = css.replace(/url\((['"]?)([^'")]+)\1\)/g, function (match, quote, url) {
    if (/^(data:|https?:|#)/i.test(url)) return match;
    const target = path.resolve(path.dirname(cssPath), url.split(/[?#]/)[0]);
    if (!fs.existsSync(target)) return match;
    return "url('" + dataUri(target) + "')";
  });
  return css;
}

function main() {
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const before = html.length;

  // 1. Inline every stylesheet (fonts become base64 data URIs inside the CSS).
  let cssCount = 0;
  html = html.replace(/[ \t]*<link rel="stylesheet" href="([^"]+)">\r?\n/g, function (match, href) {
    cssCount++;
    return '  <style data-source="' + href + '">\n' + inlineCss(href) + '\n  </style>\n';
  });

  // 2. Manifest is meaningless for a portable file opened from disk; drop the link.
  html = html.replace(/[ \t]*<link rel="manifest"[^>]*>\r?\n/g, '');

  // 3. Inline icons as data URIs.
  html = html.replace(/(<link rel="icon" type="image\/svg\+xml" href=")([^"]+)(">)/, function (m, a, href, b) {
    return a + dataUri(path.join(ROOT, href)) + b;
  });
  html = html.replace(/(<link rel="icon" type="image\/png" sizes="192x192" href=")([^"]+)(">)/, function (m, a, href, b) {
    return a + dataUri(path.join(ROOT, href)) + b;
  });
  html = html.replace(/(<link rel="apple-touch-icon" href=")([^"]+)(">)/, function (m, a, href, b) {
    return a + dataUri(path.join(ROOT, href)) + b;
  });

  // 4. Inline every script in order (classic scripts, no modules).
  let jsCount = 0;
  html = html.replace(/[ \t]*<script src="([^"]+)"><\/script>\r?\n/g, function (match, src) {
    jsCount++;
    const code = fs.readFileSync(path.join(ROOT, src), 'utf8').replace(/<\/script/gi, '<\\/script');
    return '  <script data-source="' + src + '">\n' + code + '\n  </script>\n';
  });

  // 5. Mark the build and add a small comment header.
  html = html.replace('<!doctype html>', '<!doctype html>\n<!-- Monopoly standalone portable build — everything is inlined. Works offline from any folder or device. -->');

  fs.writeFileSync(OUT, html, 'utf8');
  const kb = (n) => (n / 1024).toFixed(1) + ' KB';
  console.log('Built ' + path.basename(OUT));
  console.log('  inlined stylesheets: ' + cssCount + ' | inlined scripts: ' + jsCount);
  console.log('  index.html ' + kb(before) + '  ->  standalone ' + kb(html.length));
}

main();
