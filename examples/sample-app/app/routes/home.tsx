import type { RouteConfig, RouteLoader, RouteMetadata, RoutePage, SeoMetadata } from '@doct-velora/core';
import type { TaskItem } from '../../shared/contracts';
import { TASKS, formatTaskLabel } from '../../shared/data';
import { SiteNav } from '../components/SiteNav';

export interface HomeData {
  readonly heading: string;
  readonly labels: readonly string[];
}

const seo: SeoMetadata = {
  title: 'Velora Sample — Task Board',
  description: 'Ứng dụng mẫu Velora: SSR zero-JS, API có phân quyền và hydration tuỳ chọn.',
  canonical: '/',
};

export const config: RouteConfig = {
  path: '/',
  method: 'GET',
  hydration: false,
  seo,
};

export const metadata: RouteMetadata = {
  policy: 'public',
  scope: 'scoped',
  title: 'Home',
  tags: ['ssr', 'zero-js'],
};

export const loader: RouteLoader<HomeData> = async () => {
  const tasks: readonly TaskItem[] = TASKS;
  return { heading: seo.title, labels: tasks.map(formatTaskLabel) };
};

export const Page: RoutePage<HomeData> = (data: HomeData) => (
  <>
    <SiteNav />
    <main>
      <h1>{data.heading}</h1>
      <p>Trang này render trên server với hydration: false — HTML gốc không kèm framework JS của Velora (khi chạy dev chỉ có thêm snippet live-reload nhỏ, tắt bằng VELORA_DEV_RELOAD=0).</p>
      <p>Menu “Trang mẫu” và “API” phía trên có submenu mở bằng hover/focus, không cần JS.</p>
      <ul>
        {data.labels.map((label) => (
          <li key={label}>{label}</li>
        ))}
      </ul>
    </main>
  </>
);
