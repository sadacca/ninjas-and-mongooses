#!/usr/bin/env node
// Validates assets/sprites/manifest.json against the PNG sheets it
// references and each entity's expected cell size. Zero dependencies, by
// design (see README.md's "zero dependencies, zero build step") — reads
// PNG width/height straight out of the IHDR chunk instead of pulling in an
// image-decoding package.
//
// Usage: node tools/validate-art.mjs

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_PATH = join(ROOT, 'assets/sprites/manifest.json');

// Real pixels at WORLD_SCALE = 3 (src/data.js). Mirrors the table in
// assets/sprites/README.md and the `expected` argument each resolveFrames()
// call site passes in sprites.js — keep all three in sync if WORLD_SCALE or
// a hitbox size changes.
const EXPECTED_CELL = {
  kage: { w: 54, h: 78 },
  rikki: { w: 66, h: 90 },
  viperGrunt: { w: 66, h: 90 },
  sidewinder: { w: 66, h: 90 },
  constrictor: { w: 66, h: 90 },
  spittingCobra: { w: 66, h: 90 },
  mambaNinja: { w: 66, h: 90 },
  twinVipers: { w: 66, h: 90 },
  fang: { w: 132, h: 180 },
  nagaPriestess: { w: 132, h: 180 },
  generalOuroboros: { w: 132, h: 180 },
  trainingDummy: { w: 48, h: 72 },
  crate: { w: 48, h: 48 },
  barrel: { w: 48, h: 48 },
  sushi: { w: 24, h: 24 },
  scroll: { w: 24, h: 24 },
  coin: { w: 24, h: 24 },
};

// IHDR is always PNG's first chunk: 8-byte signature, 4-byte length,
// 4-byte "IHDR" tag, then width/height as big-endian uint32s at offset 16/20.
function readPngSize(path) {
  const buf = readFileSync(path);
  const isPng = buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a;
  if (!isPng) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function main() {
  if (!existsSync(MANIFEST_PATH)) {
    console.error(`No manifest.json at ${MANIFEST_PATH}`);
    process.exit(1);
  }

  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  const keys = Object.keys(manifest);
  if (keys.length === 0) {
    console.log('manifest.json is empty — nothing to validate (every sprite is on the procedural fallback).');
    return;
  }

  let errors = 0;
  const sheetSizeCache = new Map();

  for (const key of keys) {
    const entry = manifest[key];
    const entity = key.split('.')[0];
    const sheetPath = join(ROOT, entry.sheet);

    if (!existsSync(sheetPath)) {
      console.error(`[FAIL] ${key}: sheet "${entry.sheet}" does not exist`);
      errors++;
      continue;
    }

    if (!sheetSizeCache.has(entry.sheet)) sheetSizeCache.set(entry.sheet, readPngSize(sheetPath));
    const size = sheetSizeCache.get(entry.sheet);
    if (!size) {
      console.error(`[FAIL] ${key}: "${entry.sheet}" is not a valid PNG`);
      errors++;
      continue;
    }

    const expected = EXPECTED_CELL[entity];
    if (expected && (entry.cell.w !== expected.w || entry.cell.h !== expected.h)) {
      console.error(
        `[FAIL] ${key}: cell ${entry.cell.w}x${entry.cell.h} does not match expected ${expected.w}x${expected.h} for "${entity}"`
      );
      errors++;
    } else if (!expected) {
      console.warn(
        `[WARN] ${key}: no expected cell size known for entity "${entity}" — add it to EXPECTED_CELL in this script if it's a real roster entity`
      );
    }

    for (const { col, row } of entry.frames) {
      const maxX = (col + 1) * entry.cell.w;
      const maxY = (row + 1) * entry.cell.h;
      if (maxX > size.width || maxY > size.height) {
        console.error(
          `[FAIL] ${key}: frame {col:${col}, row:${row}} needs ${maxX}x${maxY}px but "${entry.sheet}" is only ${size.width}x${size.height}px`
        );
        errors++;
      }
    }
  }

  if (errors > 0) {
    console.error(`\n${errors} error(s) found.`);
    process.exit(1);
  }
  console.log(`All ${keys.length} manifest entries valid.`);
}

main();
