const apiRouter = require('../../src/routes');
const { buildOpenApiSpec, ROUTES } = require('../../src/docs/openapi');

/** Every "METHOD /path" the Express API router really serves (docs excluded). */
function collectRoutes(router, prefix = '') {
  const found = [];
  for (const layer of router.stack) {
    if (layer.route) {
      const path = (prefix + layer.route.path).replace(/\/$/, '') || '/';
      for (const method of Object.keys(layer.route.methods)) found.push(`${method.toUpperCase()} ${path}`);
    } else if (layer.name === 'router' && layer.handle?.stack) {
      found.push(...collectRoutes(layer.handle, prefix + (layer.rawPath || '')));
    }
  }
  return found;
}

const toOpenApiPath = (p) => p.replace(/:([A-Za-z]+)/g, '{$1}');

describe('OpenAPI documentation', () => {
  const spec = buildOpenApiSpec();

  test('documents every API route, and nothing that does not exist', () => {
    const served = collectRoutes(apiRouter)
      .filter((r) => !r.includes(' /docs'))
      .map((r) => { const [m, p] = r.split(' '); return `${m} ${toOpenApiPath(p)}`; })
      .sort();
    const documented = ROUTES.map((r) => `${r.method.toUpperCase()} ${r.path}`).sort();
    expect(documented).toEqual(served);
  });

  test('every path parameter is declared', () => {
    for (const [path, ops] of Object.entries(spec.paths)) {
      const names = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      for (const op of Object.values(ops)) {
        const declared = (op.parameters || []).filter((p) => p.in === 'path').map((p) => p.name);
        expect({ path, params: declared.sort() }).toEqual({ path, params: names.sort() });
      }
    }
  });

  test('request bodies come from the validation schemas', () => {
    const body = spec.paths['/refunds'].post.requestBody.content['application/json'].schema;
    expect(body.required).toEqual(expect.arrayContaining(['orderRef', 'amountPaise', 'reason']));
    expect(body.additionalProperties).toBe(false);
    expect(spec.paths['/refunds'].post.parameters).toEqual([
      expect.objectContaining({ name: 'Idempotency-Key', in: 'header', required: true }),
    ]);
  });

  test('public routes need no sign-in; the rest use the auth cookie', () => {
    expect(spec.paths['/auth/login'].post.security).toEqual([]);
    expect(spec.paths['/admin/tickets'].get.security).toBeUndefined();
    expect(spec.security).toEqual([{ cookieAuth: [] }]);
  });
});
