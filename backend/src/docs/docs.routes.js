const { Router } = require('express');
const { buildOpenApiSpec } = require('./openapi');

/**
 * API documentation:
 *   GET /api/docs               Swagger UI
 *   GET /api/docs/openapi.json  the OpenAPI 3 spec (import into Postman/Insomnia)
 *
 * Swagger UI's script and stylesheet load from a pinned CDN version, so the
 * backend needs no extra dependency. Only this page gets a Content-Security-
 * Policy that allows that CDN; every other response keeps Helmet's default.
 */
const SWAGGER_UI_VERSION = '5.17.14';
const CDN = `https://cdn.jsdelivr.net/npm/swagger-ui-dist@${SWAGGER_UI_VERSION}`;

const spec = buildOpenApiSpec();

const PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>CartCare API</title>
  <link rel="stylesheet" href="${CDN}/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="${CDN}/swagger-ui-bundle.js"></script>
  <script src="docs/init.js"></script>
</body>
</html>`;

// Kept out of the HTML so the page needs no 'unsafe-inline' scripts.
const INIT = `window.ui = SwaggerUIBundle({
  url: new URL('docs/openapi.json', document.baseURI).href,
  dom_id: '#swagger-ui',
  deepLinking: true,
  withCredentials: true,
  persistAuthorization: true,
});`;

const DOCS_CSP = [
  "default-src 'self'",
  `script-src 'self' ${CDN}`,
  `style-src 'self' 'unsafe-inline' ${CDN}`,
  "img-src 'self' data: https:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const router = Router();

router.get('/openapi.json', (req, res) => res.json(spec));

router.get('/init.js', (req, res) => res.type('application/javascript').send(INIT));

router.get('/', (req, res) => {
  // Relative URLs above resolve against /api/, whether or not the browser
  // requested /api/docs or /api/docs/.
  if (req.originalUrl.endsWith('/')) return res.redirect(301, req.originalUrl.replace(/\/+$/, ''));
  res.set('Content-Security-Policy', DOCS_CSP);
  return res.type('html').send(PAGE);
});

module.exports = router;
