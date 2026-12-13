import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CommentResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';

interface CommentTarget {
  readonly mediaType: 'show' | 'movie';
  readonly tmdbId: number;
}

interface UpsertVars extends CommentTarget {
  readonly body: string;
}

interface UseCommentByTargetResult {
  readonly data: CommentResponse | null | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}

interface UseMutationLike<TVars> {
  readonly mutate: (vars: TVars, options?: { onSuccess?: () => void }) => void;
  readonly isPending: boolean;
  readonly isError: boolean;
}

const useCommentByTargetMock = vi.hoisted(() => vi.fn<(target: CommentTarget) => UseCommentByTargetResult>());
const useUpsertCommentMock = vi.hoisted(() => vi.fn<() => UseMutationLike<UpsertVars>>());
const useDeleteCommentMock = vi.hoisted(() => vi.fn<(target: CommentTarget) => UseMutationLike<string>>());
const useAuthMock = vi.hoisted(() => vi.fn<() => { user: { cloudEnabled: boolean } | null }>());

vi.mock('../../../src/features/comments/hooks/use-comment.js', () => ({
  useCommentByTarget: useCommentByTargetMock,
  useUpsertComment: useUpsertCommentMock,
  useDeleteComment: useDeleteCommentMock,
}));

vi.mock('../../../src/context/AuthContext.js', () => ({
  useAuth: useAuthMock,
}));

import { CommentSection } from '../../../src/features/comments/components/CommentSection.js';

const COMMENT_ID = '22222222-2222-4222-8222-222222222222';

const savedComment: CommentResponse = {
  id: COMMENT_ID,
  mediaType: 'show',
  tmdbId: 1399,
  body: 'A masterpiece.',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function idleUpsert(mutate: UseMutationLike<UpsertVars>['mutate'] = vi.fn()): UseMutationLike<UpsertVars> {
  return { mutate, isPending: false, isError: false };
}

function idleDelete(mutate: UseMutationLike<string>['mutate'] = vi.fn()): UseMutationLike<string> {
  return { mutate, isPending: false, isError: false };
}

function noComment(): UseCommentByTargetResult {
  return { data: null, isPending: false, isError: false };
}

describe('CommentSection', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing for a non-cloud account', () => {
    useAuthMock.mockReturnValue({ user: { cloudEnabled: false } });
    useCommentByTargetMock.mockReturnValue(noComment());
    useUpsertCommentMock.mockReturnValue(idleUpsert());
    useDeleteCommentMock.mockReturnValue(idleDelete());

    const { container } = render(<CommentSection mediaType="show" tmdbId={1399} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows an editor and saves a new comment for a cloud account', async () => {
    const mutate = vi.fn<UseMutationLike<UpsertVars>['mutate']>();
    useAuthMock.mockReturnValue({ user: { cloudEnabled: true } });
    useCommentByTargetMock.mockReturnValue(noComment());
    useUpsertCommentMock.mockReturnValue(idleUpsert(mutate));
    useDeleteCommentMock.mockReturnValue(idleDelete());
    const user = userEvent.setup();

    render(<CommentSection mediaType="show" tmdbId={1399} />);

    const textarea = screen.getByRole('textbox', { name: i18n.t('comments.title') });
    await user.type(textarea, 'Loved it');
    await user.click(screen.getByRole('button', { name: i18n.t('comments.save') }));

    expect(mutate).toHaveBeenCalledTimes(1);
    const [vars, options] = mutate.mock.calls[0]!;
    expect(vars).toEqual({ mediaType: 'show', tmdbId: 1399, body: 'Loved it' });
    expect(options?.onSuccess).toBeTypeOf('function');
  });

  it('renders the saved comment with edit and delete actions', async () => {
    const deleteMutate = vi.fn<UseMutationLike<string>['mutate']>();
    useAuthMock.mockReturnValue({ user: { cloudEnabled: true } });
    useCommentByTargetMock.mockReturnValue({ data: savedComment, isPending: false, isError: false });
    useUpsertCommentMock.mockReturnValue(idleUpsert());
    useDeleteCommentMock.mockReturnValue(idleDelete(deleteMutate));
    const user = userEvent.setup();

    render(<CommentSection mediaType="show" tmdbId={1399} />);

    expect(screen.getByText('A masterpiece.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: i18n.t('comments.remove') }));
    expect(deleteMutate).toHaveBeenCalledTimes(1);
    const [id, options] = deleteMutate.mock.calls[0]!;
    expect(id).toBe(COMMENT_ID);
    expect(options?.onSuccess).toBeTypeOf('function');
  });

  it('switches to the editor pre-filled with the saved body when editing', async () => {
    useAuthMock.mockReturnValue({ user: { cloudEnabled: true } });
    useCommentByTargetMock.mockReturnValue({ data: savedComment, isPending: false, isError: false });
    useUpsertCommentMock.mockReturnValue(idleUpsert());
    useDeleteCommentMock.mockReturnValue(idleDelete());
    const user = userEvent.setup();

    render(<CommentSection mediaType="show" tmdbId={1399} />);
    await user.click(screen.getByRole('button', { name: i18n.t('comments.edit') }));

    expect(screen.getByRole('textbox', { name: i18n.t('comments.title') })).toHaveValue('A masterpiece.');
  });
});
