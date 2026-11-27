#!/usr/bin/env node
/**
 * Writes the OpenAPI spec to docs/openapi.json (repository root), for
 * reviewers or for importing into Postman / Insomnia without running the API.
 *
 *   npm run docs:export
 */
const fs = require('fs');
const path = require('path');

process.env.NODE_ENV = process.env.NODE_ENV || 'development';
const { buildOpenApiSpec } = require('../src/docs/openapi');

const spec = buildOpenApiSpec();
// A standalone file has no "this server"; point it at the local dev API.
spec.servers = [{ url: 'http://localhost:4000/api', description: 'Local development' }];

const out = path.resolve(__dirname, '../../docs/openapi.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(spec, null, 2)}\n`);
console.log(`✔ Wrote ${path.relative(process.cwd(), out)} (${Object.keys(spec.paths).length} paths)`);
