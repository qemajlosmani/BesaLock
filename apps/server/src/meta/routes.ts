import { API_VERSION, metaResponse, PRODUCT_NAME } from '@besalock/core';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';

const getMeta = createRoute({
  method: 'get',
  path: '/meta',
  responses: {
    200: {
      description: 'Server version and oldest client allowed',
      content: { 'application/json': { schema: metaResponse } },
    },
  },
});

export function metaRoutes() {
  return new OpenAPIHono().openapi(getMeta, (c) =>
    c.json(
      { name: PRODUCT_NAME, apiVersion: API_VERSION, oldestClientApiVersion: API_VERSION },
      200,
    ),
  );
}
