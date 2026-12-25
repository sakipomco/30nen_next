'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import {
  type ArticleFormState,
  autosaveArticleAction,
} from '@/app/actions/articles';
import { RichEditor } from './rich-editor';
import { FeaturedImage } from './featured-image';
import { t, tReplace, type Locale } from '@/lib/i18n';

type ArticleAction = (
  prevState: ArticleFormState,
  formData: FormData,
) => Promise<ArticleFormState>;

type Props = {
  action: ArticleAction;
  categories: { id: number; name: string; depth: number }[];
  locale?: Locale;
  // 新規作成で最初から選んでおく連載（店主が自分の担当連載を持っているとき用）。
  // 店主は全連載から選べるので、選択肢が1つにならず自動で選ばれないため。
  presetCategoryId?: number | null;
  initial?: {
    id: number;
    title: string;
    content: string;
    status?: 'draft' | 'published';
    featuredImagePath?: string | null;
    categoryId?: number | null;
    publishedAtInput?: string;
    publishedAtUtc?: string | null;
  };
};

function nowHm(): string {
  return new Date().toLocaleTimeString('ja-JP', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

// DBのUTC文字列 → 日時入力欄の値（書き手のブラウザのローカル時刻）
// 海外の書き手には「自分の時計の時刻」で見せる方針（2026-09-04 SAKI判断）。
function utcToBrowserInput(utc: string): string {
  const d = new Date(utc.replace(' ', 'T') + 'Z');
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

// 端末の時計とUTCの差（分）。夏時間があるので「今」ではなく、選んだ日時の時点の差を使う。
function browserOffset(input: string): number {
  const offset = input ? new Date(input).getTimezoneOffset() : NaN;
  return Number.isNaN(offset) ? new Date().getTimezoneOffset() : offset;
}

export function ArticleForm({
  action,
  categories,
  initial,
  locale = 'ja',
  presetCategoryId,
}: Props) {
  const [state, formAction, pending] = useActionState<
    ArticleFormState,
    FormData
  >(action, undefined);

  const autosaveEnabled = !initial || initial.status !== 'published';

  const [autoSaveStatus, setAutoSaveStatus] = useState('');

  const [articleId, setArticleId] = useState(
    initial?.id ? String(initial.id) : '',
  );

  const formRef = useRef<HTMLFormElement>(null);
  const idRef = useRef(initial?.id ? String(initial.id) : '');
  // 公開日時と端末の時間帯は、必ず state で持つ（入力欄を ref で直接書き換えない）。
  // 直接書き換えると、自動保存などで画面が描き直されたときに初期値（日本時間）へ戻り、
  // 海外の書き手の日時が日本時間として保存されてしまう（2026-12-25 に修正）。
  const [publishedAt, setPublishedAt] = useState(initial?.publishedAtInput ?? '');
  // null＝まだ端末の時間帯を読んでいない（この間、日時欄は日本時間）
  const [timeZone, setTimeZone] = useState<string | null>(null);
  const timezoneOffset = timeZone === null ? -9 * 60 : browserOffset(publishedAt);
  const lastSavedRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(() => {
    // 端末の時間帯の名前（例: 'America/Mexico_City'）。公開日時をこの時間帯の時計で表示するために送る。
    let tz = '';
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
    } catch {
      // 取れない古いブラウザは空＝日本時間扱い
    }
    // 端末の時間帯はブラウザでしか分からないので、表示後に一度だけ反映する。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTimeZone(tz);
    if (initial?.publishedAtUtc) {
      setPublishedAt(utcToBrowserInput(initial.publishedAtUtc));
    }
  }, [initial?.publishedAtUtc]);

  const defaultCategoryId =
    initial?.categoryId != null
      ? String(initial.categoryId)
      : presetCategoryId != null && categories.some((c) => c.id === presetCategoryId)
        ? String(presetCategoryId)
      : categories.length === 1
        ? String(categories[0].id)
        : '';

  function readSnapshot() {
    const f = formRef.current;
    if (!f) return null;
    const val = (name: string) => {
      const el = f.elements.namedItem(name);
      return el instanceof HTMLInputElement || el instanceof HTMLSelectElement
        ? el.value
        : '';
    };
    return {
      title: val('title'),
      content: val('content'),
      categoryId: val('categoryId'),
      featuredImage: val('featuredImage'),
      publishedAt: val('publishedAt'),
    };
  }

  async function runAutosave() {
    if (!autosaveEnabled || savingRef.current || pendingRef.current) return;
    const snap = readSnapshot();
    if (!snap) return;

    const key = JSON.stringify(snap);
    if (key === lastSavedRef.current) return;

    const contentText = snap.content.replace(/<[^>]*>/g, '').trim();
    if (!idRef.current && snap.title.trim() === '' && contentText === '') return;

    savingRef.current = true;
    setAutoSaveStatus(t('article.autosaveSaving', locale));
    try {
      const res = await autosaveArticleAction({
        id: idRef.current ? Number(idRef.current) : null,
        title: snap.title,
        content: snap.content,
        categoryId: snap.categoryId ? Number(snap.categoryId) : null,
        featuredImage: snap.featuredImage || null,
        publishedAt: snap.publishedAt || null,
        publishedAtTimezoneOffset: browserOffset(snap.publishedAt),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
      });
      if (res.ok) {
        idRef.current = String(res.id);
        setArticleId(String(res.id));
        lastSavedRef.current = key;
        setAutoSaveStatus(tReplace('article.autosaveDone', locale, { time: nowHm() }));
      } else {
        setAutoSaveStatus(t('article.autosaveFailed', locale));
      }
    } catch {
      setAutoSaveStatus(t('article.autosaveFailed', locale));
    } finally {
      savingRef.current = false;
    }
  }

  useEffect(() => {
    if (!autosaveEnabled) return;
    // この時点の日時欄はまだ日本時間なので、直後に入る端末の時刻に置き換えて覚える
    // （ずれていると、下書きを開いただけで自動保存が走ってしまう）。
    const snap = readSnapshot();
    if (snap && initial?.publishedAtUtc) {
      snap.publishedAt = utcToBrowserInput(initial.publishedAtUtc);
    }
    lastSavedRef.current = JSON.stringify(snap);
    const timer = setInterval(runAutosave, 10000);
    const onHide = () => {
      if (document.visibilityState === 'hidden') void runAutosave();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handlePublishClick(e: React.MouseEvent<HTMLButtonElement>) {
    const form = e.currentTarget.form;
    const featured = form?.elements.namedItem('featuredImage');
    const featuredSet =
      featured instanceof HTMLInputElement && featured.value.trim() !== '';
    // 本文に写真があればアイキャッチに自動採用されるので、写真ありとみなす。
    const content = form?.elements.namedItem('content');
    const bodyHasImage =
      (content instanceof HTMLInputElement || content instanceof HTMLTextAreaElement) &&
      /<img\b/i.test(content.value);
    if (featuredSet || bodyHasImage) return;
    // すでに公開中の記事は、写真のない古い記事でも更新できるように確認だけにする。
    if (initial?.status === 'published') {
      const ok = window.confirm(t('article.confirmNoImage', locale));
      if (!ok) e.preventDefault();
      return;
    }
    // これから公開する記事は、アイキャッチが無ければ公開させない（下書き保存はできる）。
    e.preventDefault();
    window.alert(t('article.publishNeedsImage', locale));
  }

  const [previewBusy, setPreviewBusy] = useState(false);

  async function handlePreviewClick() {
    if (previewBusy) return;
    setPreviewBusy(true);
    try {
      if (autosaveEnabled) {
        const snap = readSnapshot();
        const contentText = (snap?.content ?? '').replace(/<[^>]*>/g, '').trim();
        if (!idRef.current && (!snap || (snap.title.trim() === '' && contentText === ''))) {
          alert(t('article.previewEmpty', locale));
          return;
        }
        await runAutosave();
      }
      const id = idRef.current;
      if (!id) {
        alert(t('article.previewFailed', locale));
        return;
      }
      window.open(`/preview/${id}`, '_blank', 'noopener,noreferrer');
    } finally {
      setPreviewBusy(false);
    }
  }

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={articleId} readOnly />
      <input
        type="hidden"
        name="publishedAtTimezoneOffset"
        value={String(timezoneOffset)}
        readOnly
      />
      <input type="hidden" name="timeZone" value={timeZone ?? ''} readOnly />

      <label className="flex flex-col gap-1 text-sm">
        {t('article.titleLabel', locale)}
        <input
          type="text"
          name="title"
          required
          defaultValue={initial?.title ?? ''}
          className="rounded-md border border-zinc-300 px-3 py-2 text-base outline-none focus:border-zinc-500"
        />
      </label>

      <div className="flex flex-col gap-1 text-sm">
        {t('article.bodyLabel', locale)}
        <RichEditor name="content" initialHTML={initial?.content} locale={locale} />
      </div>

      <div className="flex flex-col gap-1">
        <FeaturedImage name="featuredImage" initialPath={initial?.featuredImagePath} locale={locale} />
        <span className="text-xs text-zinc-500">{t('article.featuredHint', locale)}</span>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        {t('article.publishedAtLabel', locale)}
        <input
          type="datetime-local"
          name="publishedAt"
          value={publishedAt}
          onChange={(e) => setPublishedAt(e.target.value)}
          className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-base outline-none focus:border-zinc-500"
        />
        <span className="text-xs text-zinc-500">
          {t('article.publishedAtHint', locale)}
        </span>
      </label>

      <label className="flex flex-col gap-1 text-sm">
        {t('article.categoryLabel', locale)}
        {categories.length === 0 ? (
          <span className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-700">
            {t('article.categoryEmpty', locale)}
          </span>
        ) : (
          <select
            name="categoryId"
            required
            defaultValue={defaultCategoryId}
            className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-base outline-none focus:border-zinc-500"
          >
            {!defaultCategoryId && <option value="">{t('article.categoryPlaceholder', locale)}</option>}
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {'　'.repeat(c.depth) + c.name}
              </option>
            ))}
          </select>
        )}
      </label>

      {state?.error && (
        <p className="text-sm text-red-600" role="alert">
          {state.error}
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          name="intent"
          value="draft"
          disabled={pending}
          className="rounded-md border border-zinc-300 px-4 py-2 text-base text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-60"
        >
          {pending ? t('article.saving', locale) : t('article.saveDraft', locale)}
        </button>
        <button
          type="submit"
          name="intent"
          value="publish"
          disabled={pending}
          onClick={handlePublishClick}
          className="rounded-md bg-zinc-900 px-4 py-2 text-base font-medium text-white transition-colors hover:bg-zinc-700 disabled:opacity-60"
        >
          {pending ? t('article.submitting', locale) : initial?.status === 'published' ? t('article.update', locale) : t('article.publish', locale)}
        </button>
        <button
          type="button"
          onClick={handlePreviewClick}
          disabled={pending || previewBusy}
          className="rounded-md border border-zinc-300 px-4 py-2 text-base text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-60"
        >
          {previewBusy ? t('article.previewBusy', locale) : t('article.preview', locale)}
        </button>

        <span className="text-xs text-zinc-500">
          {autosaveEnabled
            ? autoSaveStatus
            : t('article.autosaveDisabled', locale)}
        </span>
      </div>
    </form>
  );
}
