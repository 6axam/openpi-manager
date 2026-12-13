import { router } from 'expo-router';
import { create } from 'zustand';

export interface TaskSpec {
  title: string;
  command: string;
  sudo?: boolean;
  /** Shown before running, e.g. what the command does. */
  description?: string;
  /** Optional follow-up hint shown on success. */
  successHint?: string;
}

interface TaskState {
  pending: Record<string, TaskSpec>;
}

export const useTaskStore = create<TaskState>(() => ({ pending: {} }));

let seq = 0;

/** Open the live-output task screen for a long-running command. */
export function startTask(deviceId: string, spec: TaskSpec) {
  const taskId = `t${Date.now()}${++seq}`;
  useTaskStore.setState((s) => ({ pending: { ...s.pending, [taskId]: spec } }));
  router.push({ pathname: '/device/[deviceId]/task', params: { deviceId, taskId } });
}
