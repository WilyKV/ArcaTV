import { describe, expect, it } from '@jest/globals';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import type { OpenAPIObject } from '@nestjs/swagger';

import { flattenUnionQueryParameters, type ParameterObject } from './flatten-union-query-parameters.js';

/**
 * Regression coverage for the bootstrap-crashing bug: `cleanupOpenApiDoc`
 * (nestjs-zod) throws `"[cleanupOpenApiDoc] Query or url parameters must be
 * an object type"` for any query parameter generated from a non-object Zod
 * schema — exactly what `GET /api/v1/ratings/by-target`'s
 * `targetType`-discriminated union query DTO produces. This spec reproduces
 * the exact "unwrap-root" parameter shape nestjs-zod emits for that DTO (see
 * this module's doc comment) and asserts `flattenUnionQueryParameters` turns
 * it into something `cleanupOpenApiDoc` accepts, WITHOUT dropping any field.
 */
function buildDocWithUnionQueryParameter(): OpenAPIObject {
  return {
    openapi: '3.0.0',
    info: { title: 't', version: '1' },
    paths: {
      '/ratings/by-target': {
        get: {
          operationId: 'getRatingByTarget',
          parameters: [
            {
              name: 'root',
              in: 'query',
              required: false,
              'x-nestjs_zod-unwrap-root': true,
              schema: {
                oneOf: [
                  {
                    type: 'object',
                    properties: { targetType: { type: 'string', enum: ['show'] }, tmdbId: { type: 'integer' } },
                    required: ['targetType', 'tmdbId'],
                  },
                  {
                    type: 'object',
                    properties: { targetType: { type: 'string', enum: ['movie'] }, tmdbId: { type: 'integer' } },
                    required: ['targetType', 'tmdbId'],
                  },
                  {
                    type: 'object',
                    properties: {
                      targetType: { type: 'string', enum: ['season'] },
                      showTmdbId: { type: 'integer' },
                      seasonNumber: { type: 'integer' },
                    },
                    required: ['targetType', 'showTmdbId', 'seasonNumber'],
                  },
                ],
              },
            } as unknown as ParameterObject,
          ],
          responses: { '200': { description: 'ok' } },
        },
      },
      '/ratings': {
        get: {
          operationId: 'listRatings',
          parameters: [{ name: 'page', in: 'query', required: false, schema: { type: 'integer' } }],
          responses: { '200': { description: 'ok' } },
        },
      },
    },
  };
}

describe('flattenUnionQueryParameters', () => {
  it('replaces the unwrap-root union parameter with one flat parameter per field', () => {
    const result = flattenUnionQueryParameters(buildDocWithUnionQueryParameter());

    const parameters = result.paths['/ratings/by-target']?.get?.parameters as ParameterObject[];
    const byName = Object.fromEntries(parameters.map((parameter) => [parameter.name, parameter]));

    expect(Object.keys(byName).sort()).toEqual(['seasonNumber', 'showTmdbId', 'targetType', 'tmdbId']);
    expect(byName['targetType']?.required).toBe(true);
    expect(byName['targetType']?.schema).toEqual({ type: 'string', enum: ['show', 'movie', 'season'] });
    expect(byName['tmdbId']?.required).toBe(false);
    expect(byName['showTmdbId']?.required).toBe(false);
    expect(byName['seasonNumber']?.required).toBe(false);
  });

  it('leaves ordinary (non-union) query parameters untouched', () => {
    const result = flattenUnionQueryParameters(buildDocWithUnionQueryParameter());

    expect(result.paths['/ratings']?.get?.parameters).toEqual([
      { name: 'page', in: 'query', required: false, schema: { type: 'integer' } },
    ]);
  });

  it('produces a document cleanupOpenApiDoc no longer throws on', () => {
    const flattened = flattenUnionQueryParameters(buildDocWithUnionQueryParameter());

    expect(() => cleanupOpenApiDoc(flattened)).not.toThrow();
  });

  it('cleanupOpenApiDoc still throws on the un-flattened document (proves this is the real bug)', () => {
    expect(() => cleanupOpenApiDoc(buildDocWithUnionQueryParameter())).toThrow(
      '[cleanupOpenApiDoc] Query or url parameters must be an object type',
    );
  });
});
