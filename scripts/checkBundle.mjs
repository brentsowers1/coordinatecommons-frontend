#!/usr/bin/env node
import { readdir, readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const assetsDirectory = resolve('dist/assets');
const files = await readdir(assetsDirectory);
const entryFile = files.find((file) => /^index-[\w-]+\.js$/.test(file));
const countyCatalogFile = files.find((file) => /^us-county-places-[\w-]+\.js$/.test(file));

if (!entryFile || !countyCatalogFile) {
  throw new Error('Expected both the application entry chunk and the county catalog chunk.');
}

const entryPath = resolve(assetsDirectory, entryFile);
const entrySize = (await stat(entryPath)).size;
const MAXIMUM_ENTRY_BYTES = 250_000;
if (entrySize > MAXIMUM_ENTRY_BYTES) {
  throw new Error(
    `Initial entry ${entryFile} is ${entrySize} bytes; the budget is ${MAXIMUM_ENTRY_BYTES}.`
  );
}

const entrySource = await readFile(entryPath, 'utf8');
if (entrySource.includes('Fairfax County')) {
  throw new Error('The initial entry contains county catalog data.');
}

console.log(
  `Bundle budget passed: ${entryFile} is ${entrySize} bytes; county catalog is ${countyCatalogFile}.`
);
