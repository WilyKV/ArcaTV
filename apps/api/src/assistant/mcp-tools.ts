import { Injectable } from '@nestjs/common';
import {
  addListItemSchema,
  addTrackedItemSchema,
  createListSchema,
  libraryQuerySchema,
  listIdParamSchema,
  listItemIdParamSchema,
  reorderListItemsSchema,
  searchCatalogQuerySchema,
  tmdbIdSchema,
  trackedItemIdParamSchema,
  updateTrackedItemStatusSchema,
} from '@arcatv/shared';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import { GetShowAggregateUseCase } from '../catalog/application/use-cases/get-show-aggregate.use-case.js';
import { SearchCatalogUseCase } from '../catalog/application/use-cases/search-catalog.use-case.js';
import { TmdbUnavailableError } from '../catalog/domain/errors.js';
import { AddListItemUseCase } from '../lists/application/use-cases/add-list-item.use-case.js';
import { CreateListUseCase } from '../lists/application/use-cases/create-list.use-case.js';
import { GetListUseCase } from '../lists/application/use-cases/get-list.use-case.js';
import { ListListsUseCase } from '../lists/application/use-cases/list-lists.use-case.js';
import { RemoveListItemUseCase } from '../lists/application/use-cases/remove-list-item.use-case.js';
import { ReorderListItemsUseCase } from '../lists/application/use-cases/reorder-list-items.use-case.js';
import {
  DuplicateListNameError, ListItemNotFoundError, ListMediaNotFoundError, ListNotFoundError,
  ListProviderUnavailableError, ListReorderInvalidError,
  ListSeasonTargetError,
} from '../lists/domain/errors.js';
import { CreateTrackedItemUseCase } from '../tracking/application/use-cases/create-tracked-item.use-case.js';
import { ListLibraryUseCase } from '../tracking/application/use-cases/list-library.use-case.js';
import { UpdateTrackedItemStatusUseCase } from '../tracking/application/use-cases/update-tracked-item-status.use-case.js';
import { TrackedItemNotFoundError, TrackingMediaNotFoundError, TrackingProviderUnavailableError } from '../tracking/domain/errors.js';
import type { AssistantPrincipal } from './assistant-tokens.service.js';

const readOnly = { readOnlyHint: true, destructiveHint: false };
const nonDestructive = { readOnlyHint: false, destructiveHint: false };
const itemInput = listIdParamSchema.extend(addListItemSchema.shape);
const orderInput = listIdParamSchema.extend(reorderListItemsSchema.shape);
const statusInput = trackedItemIdParamSchema.extend(updateTrackedItemStatusSchema.shape);

function errorLabel(error: unknown): string {
  if (
    error instanceof TmdbUnavailableError || error instanceof ListNotFoundError || error instanceof ListItemNotFoundError ||
    error instanceof DuplicateListNameError || error instanceof ListMediaNotFoundError || error instanceof ListReorderInvalidError ||
    error instanceof ListProviderUnavailableError || error instanceof TrackedItemNotFoundError ||
    error instanceof TrackingMediaNotFoundError || error instanceof TrackingProviderUnavailableError ||
    error instanceof ListSeasonTargetError
  ) {
    return error.code + ': ' + error.message;
  }
  return 'The ArcaTV operation could not be completed.';
}

async function reply(operation: () => Promise<object>): Promise<CallToolResult> {
  try {
    const result = await operation();
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: errorLabel(error) }] };
  }
}

@Injectable()
export class McpTools {
  constructor(
    private readonly catalog: SearchCatalogUseCase,
    private readonly showAggregate: GetShowAggregateUseCase,
    private readonly library: ListLibraryUseCase,
    private readonly track: CreateTrackedItemUseCase,
    private readonly changeStatus: UpdateTrackedItemStatusUseCase,
    private readonly lists: ListListsUseCase,
    private readonly getList: GetListUseCase,
    private readonly createList: CreateListUseCase,
    private readonly addItem: AddListItemUseCase,
    private readonly removeItem: RemoveListItemUseCase,
    private readonly reorderItems: ReorderListItemsUseCase,
  ) {}

  createServer({ userId, access }: AssistantPrincipal): McpServer {
    const server = new McpServer({ name: 'ArcaTV', version: '1.0.0' });

    server.registerTool('search_titles', {
      description: 'Search films or series in ArcaTV. A year can disambiguate a title. Use the resulting tmdbId and mediaType when adding it.',
      inputSchema: searchCatalogQuerySchema,
      annotations: { ...readOnly, openWorldHint: true },
    }, (query) => reply(async () => {
      const result = await this.catalog.execute({ ...query, language: query.language ?? 'fr' });
      return {
        ...result,
        source: 'TMDB',
        results: result.results.map(({ tmdbId, title, originalTitle, year, mediaType }) => ({
          tmdbId, title, originalTitle, year, mediaType: mediaType === 'MOVIE' ? 'movie' : 'show',
        })),
      };
    }));

    server.registerTool('list_library', {
      description: 'List the connected account’s tracked films and series with viewing status. Use search to filter by title.',
      inputSchema: libraryQuerySchema,
      annotations: readOnly,
    }, (query) => reply(async () => {
      const result = await this.library.execute({
        userId, page: query.page, pageSize: query.pageSize, sort: query.sort, order: query.order,
        ...(query.status === undefined ? {} : { status: query.status }),
        ...(query.mediaType === undefined ? {} : { mediaType: query.mediaType }),
        ...(query.search === undefined ? {} : { search: query.search }),
        ...(query.ratingMin === undefined ? {} : { ratingMin: query.ratingMin }),
      });
      return {
        ...result,
        items: result.items.map(({ trackedItemId, title, tmdbId, mediaType, status, effectiveStatus, progress, rating }) => ({
          trackedItemId, title, tmdbId, mediaType, status, effectiveStatus, progress, rating,
        })),
      };
    }));

    server.registerTool('list_show_seasons', {
      description: 'List the seasons of a series by its show tmdbId from search_titles. Use a seasonNumber with add_marathon_title to add just that season.',
      inputSchema: z.object({ tmdbId: tmdbIdSchema }).strict(),
      annotations: { ...readOnly, openWorldHint: true },
    }, ({ tmdbId }) => reply(async () => {
      const result = await this.showAggregate.execute(tmdbId);
      if (result.status === 'not_found') throw new ListMediaNotFoundError();
      if (result.status === 'provider_error') throw new TmdbUnavailableError(result.retryable);
      return {
        tmdbId, title: result.aggregate.show.title,
        seasons: result.aggregate.seasons.map(({ season, episodes }) => ({
          seasonNumber: season.seasonNumber, title: season.title, episodeCount: episodes.length,
        })),
      };
    }));

    server.registerTool('list_marathons', {
      description: 'List the connected account’s private marathons and their IDs.',
      inputSchema: z.object({}).strict(),
      annotations: readOnly,
    }, () => reply(async () => {
      const { items } = await this.lists.execute({ userId });
      return { marathons: items.map(({ id, name, description, itemCount }) => ({ id, name, description, itemCount })) };
    }));

    server.registerTool('get_marathon', {
      description: 'Read one private marathon by listId. Returns films, series and seasons in viewing order with their item IDs.',
      inputSchema: listIdParamSchema,
      annotations: readOnly,
    }, ({ listId }) => reply(async () => {
      const { list, items } = await this.getList.execute({ userId, listId });
      return {
        id: list.id, name: list.name, description: list.description,
        items: items.map(({ itemId, mediaType, tmdbId, title, frenchTitle, position, seasonNumber, viewing }) => ({
          itemId, mediaType, tmdbId, title: frenchTitle ?? title, position, seasonNumber, viewing,
        })),
      };
    }));

    if (access === 'write') this.registerWrites(server, userId);
    return server;
  }

  private registerWrites(server: McpServer, userId: string): void {
    server.registerTool('track_title', {
      description: 'Add a film or series to the connected account’s library. Repeating the operation keeps the existing entry.',
      inputSchema: addTrackedItemSchema,
      annotations: { ...nonDestructive, idempotentHint: true, openWorldHint: true },
    }, ({ tmdbId, mediaType, status }) => reply(async () => {
      const { record, created } = await this.track.executeDetailed({
        userId, tmdbId, mediaType, ...(status === undefined ? {} : { status }),
      });
      return { trackedItemId: record.id, status: record.status, created };
    }));

    server.registerTool('update_watch_status', {
      description: 'Set the viewing status of a tracked item in the connected account’s library.',
      inputSchema: statusInput,
      annotations: { ...nonDestructive, idempotentHint: true },
    }, (input) => reply(async () => {
      const record = await this.changeStatus.execute({ userId, ...input });
      return { trackedItemId: record.id, status: record.status };
    }));

    server.registerTool('create_marathon', {
      description: 'Create a private marathon for the connected account.',
      inputSchema: createListSchema.omit({ coverImage: true }),
      annotations: nonDestructive,
    }, ({ name, description }) => reply(async () => {
      const list = await this.createList.execute({ userId, name, ...(description === undefined ? {} : { description }) });
      return { id: list.id, name: list.name, description: list.description };
    }));

    server.registerTool('add_marathon_title', {
      description: 'Append a film, full series, or one season to a private marathon. Use the tmdbId from search_titles and optional seasonNumber from list_show_seasons for a series. Repeating the same entry keeps its position.',
      inputSchema: itemInput,
      annotations: { ...nonDestructive, idempotentHint: true, openWorldHint: true },
    }, (input) => reply(async () => {
      const result = await this.addItem.executeDetailed({ userId, ...input });
      return {
        itemId: result.record.id, tmdbId: input.tmdbId, mediaType: input.mediaType,
        title: result.record.frenchTitle ?? result.record.title, seasonNumber: result.record.seasonNumber,
        position: result.record.position, created: result.created,
      };
    }));

    server.registerTool('remove_marathon_title', {
      description: 'Remove an item by itemId from the specified private marathon.',
      inputSchema: listItemIdParamSchema,
      annotations: { readOnlyHint: false, destructiveHint: true },
    }, (input) => reply(async () => {
      await this.removeItem.execute({ userId, ...input });
      return { removed: true };
    }));

    server.registerTool('reorder_marathon_titles', {
      description: 'Set the order of the titles. Supply every current itemId exactly once, in the intended order.',
      inputSchema: orderInput,
      annotations: { ...nonDestructive, idempotentHint: true },
    }, (input) => reply(async () => {
      await this.reorderItems.execute({ userId, ...input });
      return { reordered: true };
    }));
  }
}
