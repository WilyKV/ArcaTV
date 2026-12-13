import { isDeepStrictEqual } from 'node:util';

import type { OpenAPIObject } from '@nestjs/swagger';

/**
 * `@nestjs/swagger` only re-exports `OpenAPIObject` at its package root (its
 * `ParameterObject`/`SchemaObject`/`OperationObject` types live under an
 * internal `interfaces/` path this package doesn't publish) — so these are
 * derived structurally FROM `OpenAPIObject` instead of importing names that
 * don't exist on the public API surface. `ReferenceObject` (`{ $ref: string
 * }`, OpenAPI's `$ref` wrapper) is declared directly — it's part of the
 * OpenAPI 3 spec itself, not an nestjs/swagger implementation detail.
 */
type ReferenceObject = { $ref: string };
type PathItemObject = OpenAPIObject['paths'][string];
type OperationObject = NonNullable<PathItemObject['get']>;
type ParameterOrReferenceObject = NonNullable<OperationObject['parameters']>[number];
export type ParameterObject = Exclude<ParameterOrReferenceObject, ReferenceObject>;
type SchemaOrReferenceObject = NonNullable<ParameterObject['schema']>;
type SchemaObject = Exclude<SchemaOrReferenceObject, ReferenceObject>;

/**
 * `createZodDto`'s OpenAPI metadata factory (nestjs-zod) can only describe a
 * `@Query()`/`@Param()` DTO as a flat record of OpenAPI parameters when its
 * Zod schema is a plain `z.object`. When it isn't — e.g.
 * `ratingByTargetQuerySchema` (packages/shared/src/contracts/ratings.contract.ts)
 * is a `targetType`-discriminated union, backing `GET /api/v1/ratings/by-target`'s
 * `RatingByTargetQueryDto` — nestjs-zod instead emits a single synthetic
 * "root" parameter carrying its private `x-nestjs_zod-unwrap-root` marker and
 * a `oneOf` schema. That marker is meant to be unwrapped for REQUEST BODIES
 * only; `cleanupOpenApiDoc` (called from main.ts before `SwaggerModule.setup`)
 * explicitly throws `"[cleanupOpenApiDoc] Query or url parameters must be an
 * object type"` when it finds one on a parameter, which crashes the whole
 * bootstrap.
 *
 * Rather than relaxing `ratingByTargetQuerySchema` to a plain object (which
 * would weaken the runtime contract — each branch requiring exactly its own
 * identity fields — see that schema's doc comment) this module runs BEFORE
 * `cleanupOpenApiDoc` and rewrites any such "unwrap-root" parameter into a
 * flat, human-readable set of parameters — one per field appearing across
 * any branch of the union, `required` only where the field is required in
 * EVERY branch. Purely a documentation-shape fix: it never touches runtime
 * validation, DTOs, or route behavior.
 */
const UNWRAP_ROOT_SENTINEL = 'x-nestjs_zod-unwrap-root';

const OPERATION_KEYS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;

function isReferenceObject(value: object): value is ReferenceObject {
  return '$ref' in value;
}

function isUnwrapRootParameter(parameter: ParameterOrReferenceObject): parameter is ParameterObject {
  return !isReferenceObject(parameter) && UNWRAP_ROOT_SENTINEL in parameter;
}

/** Merges the per-branch schemas found for a single field name into one OpenAPI schema. */
function mergeFieldSchemas(schemas: SchemaObject[]): SchemaObject {
  const unique = schemas.filter((schema, index) => schemas.findIndex((other) => isDeepStrictEqual(other, schema)) === index);
  const [first, ...rest] = unique;
  if (unique.length === 1 && first !== undefined) {
    return first;
  }
  const canMergeAsEnum =
    first !== undefined &&
    Array.isArray(first.enum) &&
    rest.every((schema) => {
      const { enum: schemaEnum, ...schemaRest } = schema;
      const { enum: _firstEnum, ...firstRest } = first;
      return Array.isArray(schemaEnum) && isDeepStrictEqual(schemaRest, firstRest);
    });
  if (canMergeAsEnum && first !== undefined) {
    const mergedEnum: unknown[] = unique.flatMap((schema): unknown[] => (Array.isArray(schema.enum) ? schema.enum : []));
    return { ...first, enum: mergedEnum };
  }
  return { oneOf: unique };
}

/** Splits one "unwrap-root" union parameter into one flat parameter per field across all its branches. */
function flattenUnionParameter(parameter: ParameterObject): ParameterObject[] {
  const schema = parameter.schema;
  const branches = (schema && !isReferenceObject(schema) ? schema.oneOf : undefined)?.filter(
    (branch): branch is SchemaObject => !isReferenceObject(branch) && branch.properties !== undefined,
  );
  if (!branches || branches.length === 0) {
    return [parameter];
  }

  const fieldNames = new Set<string>();
  for (const branch of branches) {
    for (const fieldName of Object.keys(branch.properties ?? {})) {
      fieldNames.add(fieldName);
    }
  }

  return Array.from(fieldNames).map((fieldName) => {
    const schemasForField = branches
      .map((branch) => branch.properties?.[fieldName])
      .filter((fieldSchema): fieldSchema is SchemaObject => fieldSchema !== undefined && !isReferenceObject(fieldSchema));
    const requiredEverywhere =
      schemasForField.length === branches.length && branches.every((branch) => (branch.required ?? []).includes(fieldName));

    return {
      name: fieldName,
      in: parameter.in,
      required: requiredEverywhere,
      schema: mergeFieldSchemas(schemasForField),
    };
  });
}

/** Named (rather than inline in the `.flatMap` call) so its return type is explicit — an inline ternary returning either `ParameterObject[]` or `ReferenceObject[]` confuses `Array.flatMap`'s generic inference. */
function flattenParameterIfUnionQuery(parameter: ParameterOrReferenceObject): ParameterOrReferenceObject[] {
  return isUnwrapRootParameter(parameter) ? flattenUnionParameter(parameter) : [parameter];
}

function flattenOperationParameters(operation: OperationObject): void {
  if (!operation.parameters) {
    return;
  }
  operation.parameters = operation.parameters.flatMap(flattenParameterIfUnionQuery);
}

/**
 * Rewrites every "unwrap-root" query/path parameter in `doc` (see module doc
 * comment) into a flat parameter list. Call this on the document returned by
 * `SwaggerModule.createDocument` BEFORE passing it to `cleanupOpenApiDoc`.
 */
export function flattenUnionQueryParameters(doc: OpenAPIObject): OpenAPIObject {
  const cloned = structuredClone(doc);
  for (const pathItem of Object.values(cloned.paths)) {
    for (const operationKey of OPERATION_KEYS) {
      const operation = pathItem[operationKey];
      if (operation) {
        flattenOperationParameters(operation);
      }
    }
  }
  return cloned;
}
