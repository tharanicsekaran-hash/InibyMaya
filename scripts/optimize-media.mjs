// Makes small WebP copies of everything in public/media, into public/media-opt.
// Runs before every build, so photos uploaded in the admin console are covered by
// the deploy their upload triggers. Originals are never modified.
import { mkdir, readdir, stat } from 'node:fs/promises';
import { cpus } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const SOURCE = 'public/media';
const TARGET = 'public/media-opt';
const IMAGE = /\.(png|jpe?g|jfif|webp)$/i;
const WIDE_FOLDERS = ['hero', 'offers'];

const queue = [];
for (const entry of await readdir(SOURCE, { recursive: true, withFileTypes: true })) {
  if (entry.isFile() && IMAGE.test(entry.name)) {
    queue.push(path.relative(SOURCE, path.join(entry.parentPath, entry.name)));
  }
}

let made = 0, reused = 0, failed = 0;

async function optimize(file) {
  const output = path.join(TARGET, `${file}.webp`);
  if (await stat(output).catch(() => null)) {
    reused++;
    return;
  }
  const width = WIDE_FOLDERS.includes(file.split(path.sep)[0]) ? 1920 : 1000;
  try {
    await mkdir(path.dirname(output), { recursive: true });
    await sharp(path.join(SOURCE, file))
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(output);
    made++;
  } catch (err) {
    // The site falls back to the original photo, so one bad file must not block a deploy
    failed++;
    console.warn(`Skipped ${file}: ${err.message}`);
  }
}

await Promise.all(Array.from({ length: cpus().length }, async () => {
  while (queue.length) await optimize(queue.pop());
}));

console.log(`Optimized images: ${made} made, ${reused} reused, ${failed} skipped`);
