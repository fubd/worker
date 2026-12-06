import { useEffect } from 'react';

import { useWorkspaceStore } from './store';

export function useWorkspaceShortcut(): void {
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        useWorkspaceStore.setState({ commandPaletteOpen: true });
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);
}
