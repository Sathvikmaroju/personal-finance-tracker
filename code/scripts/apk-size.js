'use strict';
// APK size check (BD-25, BD-42): exits 1 when the file is over 25,000,000 bytes, the stricter reading of "25 MB".
// Usage: node scripts/apk-size.js <path-to-apk>
const fs = require('fs');

const LIMIT_BYTES = 25000000;

const target = process.argv[2];
if (!target) {
  console.error('usage: node scripts/apk-size.js <path-to-apk>');
  process.exit(1);
}

let stat;
try {
  stat = fs.statSync(target);
} catch {
  console.error(`apk-size: cannot read "${target}" (file not found)`);
  process.exit(1);
}
if (!stat.isFile()) {
  console.error(`apk-size: "${target}" is not a file`);
  process.exit(1);
}

if (stat.size > LIMIT_BYTES) {
  console.error(`apk-size: ${stat.size} bytes is over the limit of ${LIMIT_BYTES} bytes (BD-25)`);
  process.exit(1);
}
console.log(`apk-size: ${stat.size} bytes, within the limit of ${LIMIT_BYTES} bytes (BD-25)`);
