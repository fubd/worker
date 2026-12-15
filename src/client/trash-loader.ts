import type { AccountUsage, AuthUser, DocumentSummary, FolderSummary } from '@/shared/types';
import { api, ApiError } from './api/client';
import { errorMessage } from './errors';

export interface TrashRouteData {
  error: string | null;
  folders: FolderSummary[];
  initialPlaceholder?: boolean;
  items: DocumentSummary[];
  nextCursor: string | null;
  trashCounts: { today: number; earlier: number } | null;
  unauthorized: boolean;
  usage: AccountUsage | null;
  user: AuthUser | null;
}

function emptyTrashRouteData(): TrashRouteData {
  return {
    error: null,
    folders: [],
    initialPlaceholder: true,
    items: [],
    nextCursor: null,
    trashCounts: null,
    unauthorized: false,
    usage: null,
    user: null,
  };
}

export async function loadTrashRouteData(): Promise<TrashRouteData> {
  if (typeof window === 'undefined') return emptyTrashRouteData();

  try {
    const [workspace, account] = await Promise.all([
      api.getWorkspace({ trash: true }),
      api.getAccountSummary().catch(() => null),
    ]);

    return {
      error: null,
      folders: workspace.folders,
      items: workspace.documents.items,
      nextCursor: workspace.documents.nextCursor,
      trashCounts: workspace.trashCounts ?? null,
      unauthorized: false,
      usage: account?.usage ?? null,
      user: workspace.user,
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return {
        error: null,
        folders: [],
        items: [],
        nextCursor: null,
        trashCounts: null,
        unauthorized: true,
        usage: null,
        user: null,
      };
    }

    return {
      error: errorMessage(error, '回收站加载失败'),
      folders: [],
      items: [],
      nextCursor: null,
      trashCounts: null,
      unauthorized: false,
      usage: null,
      user: null,
    };
  }
}
