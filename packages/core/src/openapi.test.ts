import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseOpenApiSpec } from './openapi.js';

const GUINEA_PIG_SPEC = resolve(
  import.meta.dirname,
  '../../../examples/guinea-pig-api/openapi.yaml',
);

describe('parseOpenApiSpec', () => {
  it('parses all endpoints and dereferences schemas from guinea-pig-api', async () => {
    const endpoints = await parseOpenApiSpec(GUINEA_PIG_SPEC);

    expect(endpoints).toHaveLength(5);

    const health = endpoints.find((e) => e.method === 'GET' && e.path === '/health');
    expect(health).toBeDefined();
    expect(health?.requiresAuth).toBe(false);
    expect(health?.responseSchemas['200']).toBeDefined();

    const createOrder = endpoints.find(
      (e) => e.method === 'POST' && e.path === '/v1/orders',
    );
    expect(createOrder).toBeDefined();
    expect(createOrder?.requiresAuth).toBe(true);
    expect(createOrder?.requestBodySchema).toMatchObject({
      type: 'object',
      required: ['customer_email', 'items', 'shipping_address'],
    });
    expect(createOrder?.responseSchemas['201']).toMatchObject({
      type: 'object',
    });

    const getOrder = endpoints.find(
      (e) => e.method === 'GET' && e.path === '/v1/orders/{id}',
    );
    expect(getOrder).toBeDefined();
    expect(getOrder?.parameters).toEqual([
      {
        name: 'id',
        in: 'path',
        required: true,
        schema: { type: 'string' },
      },
    ]);
    const orderProps = getOrder?.responseSchemas['200']?.properties as Record<
      string,
      Record<string, unknown>
    >;
    expect(orderProps?.total?.type).toBe('number');
  });
});
