import { create } from "zustand";

export type Session = {
  identity: string;
  displayName: string;
  workspaceId: string;
  workspaceName: string;
  role: string;
};
export type Category = { id: string; name: string; slug: string };
export type Subtask = {
  id: string;
  title: string;
  completed: boolean;
  revision: number;
};
export type Task = {
  id: string;
  workspaceId: string;
  title: string;
  description: string;
  categoryId: string | null;
  priority: "low" | "normal" | "high";
  completedAt: number | null;
  revision: number;
  updatedAt: number;
};
type ApiErrorShape = {
  error?: string;
  message?: string;
  currentRevision?: number;
  currentTask?: Task;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details: ApiErrorShape = {},
  ) {
    super(message);
  }
}

// Provider/database details stay behind this same-origin HTTP contract.
// React only receives domain records; the backend owns authorization and SQL.
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => ({}))) as ApiErrorShape & T;
  if (!response.ok) {
    throw new ApiError(
      body.message ?? "The local prototype could not complete that request.",
      response.status,
      body,
    );
  }
  return body;
}

type PrototypeStorage = { request: typeof request };

export const usePrototypeStorage = create<PrototypeStorage>(() => ({
  request,
}));
