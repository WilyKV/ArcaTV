import type {
  AddListItem,
  CreateList,
  ListDetailResponse,
  ListIdParam,
  ListItemIdParam,
  ListItemMediaType,
  ListItemResponse,
  ListListsResponse,
  ListResponse,
  RenameList,
  ReorderListItems,
} from '../contracts/lists.contract.js';

/** DTO aliases re-exported for consumers that prefer importing from `dto/`. */
export type ListItemMediaTypeDto = ListItemMediaType;
export type CreateListDto = CreateList;
export type RenameListDto = RenameList;
export type ListIdParamDto = ListIdParam;
export type ListResponseDto = ListResponse;
export type ListListsResponseDto = ListListsResponse;
export type ListItemIdParamDto = ListItemIdParam;
export type AddListItemDto = AddListItem;
export type ListItemResponseDto = ListItemResponse;
export type ListDetailResponseDto = ListDetailResponse;
export type ReorderListItemsDto = ReorderListItems;
