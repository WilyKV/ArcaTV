import { createListSchema, MAX_LIST_DESCRIPTION_LENGTH, MAX_LIST_NAME_LENGTH, renameListSchema } from '@arcatv/shared';
import type { CreateList, ListResponse, RenameList } from '@arcatv/shared';
import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../../components/ui/Button.js';
import { ErrorBanner } from '../../../components/ui/ErrorBanner.js';
import { Field } from '../../../components/ui/Field.js';
import { MarathonCoverField } from './MarathonCoverField.js';

interface DialogState {
  readonly saving: boolean;
  readonly failed: boolean;
  readonly onDismiss: () => void;
}

type Props = DialogState & (
  | { readonly mode: 'create'; readonly onSave: (input: CreateList) => void }
  | {
    readonly mode: 'edit';
    readonly list: Pick<ListResponse, 'name' | 'description' | 'coverImage'>;
    readonly onSave: (input: RenameList) => void;
  }
);

export function MarathonEditorDialog(props: Props): JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const nameId = id + '-name';
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  const current = props.mode === 'edit' ? props.list : undefined;
  const [name, setName] = useState(current?.name ?? '');
  const [description, setDescription] = useState(current?.description ?? '');
  const [coverImage, setCoverImage] = useState<string | null | undefined>();
  const [preparingCover, setPreparingCover] = useState(false);
  const [nameError, setNameError] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    if (element && !element.open) element.showModal();
    document.getElementById(nameId)?.focus();
    return () => {
      if (element?.open) element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [nameId]);

  function dismiss(): void {
    if (!props.saving) props.onDismiss();
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (props.saving || preparingCover) return;
    const trimmed = description.trim();
    const input = { name, ...(trimmed === '' ? {} : { description: trimmed }) };

    if (props.mode === 'edit') {
      const result = renameListSchema.safeParse({ ...input, ...(coverImage === undefined ? {} : { coverImage }) });
      if (result.success) {
        setNameError(false);
        props.onSave(result.data);
        return;
      }
    } else {
      const result = createListSchema.safeParse({ ...input, ...(coverImage == null ? {} : { coverImage }) });
      if (result.success) {
        setNameError(false);
        props.onSave(result.data);
        return;
      }
    }
    setNameError(true);
    document.getElementById(nameId)?.focus();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id + '-title'}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.isPrimary && event.button === 0 && event.target === event.currentTarget;
      }}
      onPointerCancel={() => { pressedBackdrop.current = false; }}
      onPointerUp={(event) => {
        const close = pressedBackdrop.current && event.target === event.currentTarget;
        pressedBackdrop.current = false;
        if (close) dismiss();
      }}
      className="fixed inset-x-0 top-auto bottom-0 m-0 h-fit max-h-[92dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-slate-950/80 sm:inset-0 sm:m-auto sm:w-[calc(100%-2rem)] sm:max-w-lg sm:rounded-2xl"
    >
      <div>
        <header className="flex items-center justify-between gap-3 border-b border-sky-900/70 bg-linear-to-br from-sky-950 to-slate-900 px-5 py-4">
          <h2 id={id + '-title'} className="text-lg font-semibold">{t(props.mode === 'edit' ? 'lists.editMarathon' : 'lists.newMarathon')}</h2>
          <button type="button" disabled={props.saving} onClick={dismiss} aria-label={t('lists.closePicker')}
            className="grid size-10 shrink-0 place-items-center rounded-lg border border-slate-700 text-xl text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-50">
            <span aria-hidden="true">×</span>
          </button>
        </header>
        <form onSubmit={submit} noValidate className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <Field id={nameId} label={t('lists.nameLabel')} placeholder={t('lists.nameExample')} maxLength={MAX_LIST_NAME_LENGTH}
            value={name} disabled={props.saving} onChange={(event) => { setName(event.target.value); setNameError(false); }}
            error={nameError ? t('lists.invalidName') : undefined} />
          <div className="flex flex-col gap-1">
            <label htmlFor={id + '-description'} className="text-sm font-medium text-slate-300">{t('lists.descriptionLabel')}</label>
            <textarea id={id + '-description'} rows={2} maxLength={MAX_LIST_DESCRIPTION_LENGTH} value={description}
              disabled={props.saving} onChange={(event) => setDescription(event.target.value)}
              className="w-full resize-y rounded-md border border-slate-700 bg-slate-950/60 p-2.5 text-sm focus-visible:outline-2 focus-visible:outline-sky-400" />
          </div>
          <MarathonCoverField id={id + '-cover'} image={coverImage === undefined ? current?.coverImage : coverImage}
            preparing={preparingCover} disabled={props.saving} onPreparing={setPreparingCover} onChange={setCoverImage} />
          {props.failed && <ErrorBanner message={t(props.mode === 'edit' ? 'lists.editError' : 'lists.createError')} />}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={props.saving} onClick={dismiss}
              className="min-h-11 rounded-lg px-3 text-sm text-slate-300 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-50">
              {t('lists.cancel')}
            </button>
            <Button type="submit" isLoading={props.saving} disabled={preparingCover}>{t(props.mode === 'edit' ? 'lists.saveMarathon' : 'lists.create')}</Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
