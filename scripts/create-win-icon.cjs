'use strict';

// Wrap the existing 512x512 PWA PNG in a Windows ICO container.
// ICO supports embedded PNG payloads; no re-encoding or external dependency is needed.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const sourcePath = path.join(root, 'icon-512.png');
const outputPath = path.join(root, 'icon.ico');
const png = fs.readFileSync(sourcePath);
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
if (png.length < 24 || !png.subarray(0, 8).equals(pngSignature) || png.toString('ascii', 12, 16) !== 'IHDR') {
  throw new Error('icon-512.png is not a valid PNG image');
}
const width = png.readUInt32BE(16);
const height = png.readUInt32BE(20);
if (width < 256 || height < 256 || width !== height || width > 2560) {
  throw new Error(`Expected a square PNG icon of at least 256x256, received ${width}x${height}`);
}
const header = Buffer.alloc(22);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // ICO resource type
header.writeUInt16LE(1, 4); // one image
// In ICO directory entries, zero represents 256 pixels or larger.
header.writeUInt8(width >= 256 ? 0 : width, 6);
header.writeUInt8(height >= 256 ? 0 : height, 7);
header.writeUInt8(0, 8); // palette
header.writeUInt8(0, 9); // reserved
header.writeUInt16LE(1, 10); // color planes
header.writeUInt16LE(32, 12); // bits per pixel
header.writeUInt32LE(png.length, 14);
header.writeUInt32LE(header.length, 18);
fs.writeFileSync(outputPath, Buffer.concat([header, png]));
console.log(`Generated Windows icon: icon.ico (${width}x${height} PNG payload)`);
