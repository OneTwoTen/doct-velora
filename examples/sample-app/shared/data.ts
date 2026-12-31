import type { TaskItem } from './contracts';

/** Dữ liệu mẫu dùng cả ở loader (app/) và API (server/). */
export const TASKS: readonly TaskItem[] = [
  { id: 'task-1', title: 'Đọc tài liệu Velora', status: 'done' },
  { id: 'task-2', title: 'Chạy trang chủ SSR zero-JS', status: 'doing' },
  { id: 'task-3', title: 'Thử trang interactive có hydration', status: 'todo' },
];

export function formatTaskLabel(task: TaskItem): string {
  return `${task.id}: ${task.title} [${task.status}]`;
}
