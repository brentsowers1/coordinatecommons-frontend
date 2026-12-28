#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceDirectory = resolve(rootDirectory, 'src/data/catalogs');
const outputDirectory = resolve(sourceDirectory, 'generated');

async function readCatalog(name) {
  return JSON.parse(await readFile(resolve(sourceDirectory, `${name}.json`), 'utf8'));
}

async function writeJson(name, value) {
  await writeFile(resolve(outputDirectory, name), `${JSON.stringify(value, null, 2)}\n`);
}

const [countryCatalog, stateCatalog, countyCatalog] = await Promise.all([
  readCatalog('country'),
  readCatalog('us-state'),
  readCatalog('us-county'),
]);

const stateById = new Map(stateCatalog.places.map((state) => [state.placeId, state]));
const countyCountByStateId = new Map();
for (const { parentId } of countyCatalog.places) {
  countyCountByStateId.set(parentId, (countyCountByStateId.get(parentId) ?? 0) + 1);
}

await mkdir(outputDirectory, { recursive: true });
await Promise.all([
  writeJson('place-category-manifest.json', [countryCatalog, stateCatalog, countyCatalog].map((catalog) => ({
    placeCategory: catalog.placeCategory,
    minimumZoom: catalog.minimumZoom,
    totalCount: catalog.places.length,
  }))),
  writeJson('country-places.json', countryCatalog.places.map(({ placeId, name }) => ({ placeId, name }))),
  writeJson('us-state-places.json', stateCatalog.places.map(({ placeId, name }) => ({ placeId, name }))),
  writeJson(
    'us-county-places.json',
    countyCatalog.places.map(({ placeId, name, parentId }) => ({
      placeId,
      name: `${name}, ${stateById.get(parentId).abbreviation}`,
      parentId,
    }))
  ),
  writeJson(
    'us-county-state-index.json',
    Object.fromEntries(countyCatalog.places.map(({ placeId, parentId }) => [placeId, parentId]))
  ),
  writeJson(
    'us-state-county-totals.json',
    stateCatalog.places.map(({ placeId, name, abbreviation }) => ({
      stateId: placeId,
      name,
      abbreviation,
      countyCount: countyCountByStateId.get(placeId) ?? 0,
    }))
  ),
]);
