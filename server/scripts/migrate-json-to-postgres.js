import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { closeRuntimeStore, flattenRuntimeState, prisma, writeRuntimeState } from '../storage/runtime-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.join(__dirname, '..', 'data', 'cupback_db.json');

function normalizeCafes(cafes) {
  if (Array.isArray(cafes)) return Object.fromEntries(cafes.map((cafe) => [cafe.id, cafe]));
  return cafes && typeof cafes === 'object' ? cafes : {};
}

async function main() {
  if (!fs.existsSync(sourcePath)) throw new Error(`Legacy data file not found: ${sourcePath}`);
  const imported = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  imported.cafes = normalizeCafes(imported.cafes);
  if (Object.keys(imported.cafes).length === 0) throw new Error('Legacy JSON has no cafes; import cancelled.');

  const expected = flattenRuntimeState(imported);
  const expectedRecords = expected.size;
  const existingRows = await prisma.runtimeRecord.findMany();
  const beforeCount = existingRows.length;
  const snapshot = new Map(existingRows.map((row) => [`${row.collection}\u0000${row.recordId}`, row.payload]));

  if (existingRows.length > 0) {
    const matchesSource = existingRows.length === expected.size && existingRows.every((row) => {
      const key = `${row.collection}\u0000${row.recordId}`;
      const sourceRecord = expected.get(key);
      return sourceRecord && isDeepStrictEqual(row.payload, sourceRecord.payload);
    });
    if (!matchesSource) {
      throw new Error('PostgreSQL already contains data that differs from the JSON source. Import stopped to prevent overwriting newer database records.');
    }
  }

  await writeRuntimeState(imported, snapshot);
  const afterCount = await prisma.runtimeRecord.count();
  if (afterCount !== expectedRecords) {
    throw new Error(`Import verification failed: expected ${expectedRecords} records, found ${afterCount}.`);
  }
  console.log(JSON.stringify({
    success: true,
    source: sourcePath,
    cafes: Object.keys(imported.cafes).length,
    importedRecords: expectedRecords,
    recordsBefore: beforeCount,
    recordsAfter: afterCount,
    sourcePreserved: true,
  }, null, 2));
}

main()
  .catch((error) => {
    console.error('JSON to PostgreSQL import failed:', error.message);
    process.exitCode = 1;
  })
  .finally(closeRuntimeStore);
