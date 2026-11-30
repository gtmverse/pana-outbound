#!/usr/bin/env node
/**
 * Download OpenAPI schema from production for local doc generation.
 * Usage: node scripts/fetch-openapi-schema.mjs [outputPath]
 */
import {writeFileSync, mkdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outputPath =
  process.argv[2] ?? resolve(__dirname, '../static/openapi-schema.yaml');
const schemaUrl =
  process.env.OPENAPI_SCHEMA_URL ??
  'https://eventsapi.pana.space/api/schema/?format=yaml';

const response = await fetch(schemaUrl);
if (!response.ok) {
  console.error(`Failed to fetch schema: ${response.status} ${response.statusText}`);
  process.exit(1);
}

const yaml = await response.text();
mkdirSync(dirname(outputPath), {recursive: true});
writeFileSync(outputPath, yaml, 'utf8');
console.log(`Wrote OpenAPI schema to ${outputPath}`);
