import Link from 'next/link';
import { requireUser } from '@/auth/session';
import { saveArticleAction } from '@/app/actions/articles';
import { getCategoriesForUser, listSelectableCategories } from '@/db/categories';
import { ArticleForm } from '../article-form';
import { t, type Locale } from '@/lib/i18n';

export const metadata = {
  title: '新規作成｜30nen',
};

export default async function NewArticlePage() {
  const user = await requireUser();
  const locale = (user.locale ?? 'ja') as Locale;
  const categories = await listSelectableCategories(user);
  // 店主（admin）は全連載から選べるので、選択肢が1つにならず自動で選ばれない。
  // 店主自身に担当連載が1つ決まっていれば、それを最初から選んでおく
  // （SAKIが店主アカウントで日記を書くとき、毎回連載を選ぶ手間をなくす 2026-11-23）。
  const assigned = user.role === 'admin' ? await getCategoriesForUser(user.id) : [];
  const presetCategoryId = assigned.length === 1 ? assigned[0].id : null;

  return (
    <div className="flex flex-1 flex-col items-center bg-zinc-50 px-4 py-12">
      <div className="w-full max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-xl font-semibold text-zinc-900">{t('article.newTitle', locale)}</h1>
          <Link href="/admin" className="text-sm text-zinc-500 hover:underline">
            {t('admin.backToList', locale)}
          </Link>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-6">
          <ArticleForm
            action={saveArticleAction}
            categories={categories}
            locale={locale}
            presetCategoryId={presetCategoryId}
          />
        </div>
      </div>
    </div>
  );
}
