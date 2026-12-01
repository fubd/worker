let currentUserId: number | null = null;

export function getWorkspaceSessionUserId(): number | null {
  return currentUserId;
}

export function setWorkspaceSessionUserId(userId: number | null): void {
  currentUserId = userId;
}
