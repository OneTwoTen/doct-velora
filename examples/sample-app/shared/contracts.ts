/** Contract dùng chung app/ và server/ (không chứa import server-only). */

export type TaskStatus = 'todo' | 'doing' | 'done';

export interface TaskItem {
  readonly id: string;
  readonly title: string;
  readonly status: TaskStatus;
}

export interface TasksResponse {
  readonly ok: true;
  readonly items: readonly TaskItem[];
}

export interface HealthResponse {
  readonly ok: true;
  readonly status: 'healthy';
  readonly app: string;
}
