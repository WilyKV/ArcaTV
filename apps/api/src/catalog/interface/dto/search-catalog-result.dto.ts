import { searchCatalogResultSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI, InitialPrompt.md §9): response-side counterpart of
 * `SearchCatalogQueryDto` — used only as `@ApiOkResponse({ type })`'s schema
 * source on `CatalogController.search` (catalog.controller.ts), never for
 * validation (nothing parses an outgoing response through a DTO). Additive:
 * documents the existing `searchCatalogResultSchema` contract in Swagger,
 * changes no runtime behavior.
 */
export class SearchCatalogResultDto extends createZodDto(searchCatalogResultSchema) {}
