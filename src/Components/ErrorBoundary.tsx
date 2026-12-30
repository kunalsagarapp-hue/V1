import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Varkyro ErrorBoundary caught:', error);
    const msg = error?.message || '';
    if (
      msg.includes('dynamically imported module') ||
      msg.includes('Loading chunk') ||
      msg.includes('Failed to fetch')
    ) {
      const lastReload = sessionStorage.getItem('varkyro_chunk_reload');
      const now = Date.now();
      if (!lastReload || now - Number(lastReload) > 10000) {
        sessionStorage.setItem('varkyro_chunk_reload', String(now));
        window.location.reload();
      }
    }
  }

  render() {
    if (this.state.hasError) {
      const isChunkError =
        this.state.message.includes('dynamically imported module') ||
        this.state.message.includes('Loading chunk') ||
        this.state.message.includes('Failed to fetch');

      return (
        <div className="min-h-screen bg-[#040405] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full border border-white/12 bg-[#08080A] rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold tracking-tight text-white">
              {isChunkError ? 'Updating Workspace' : 'Something went wrong'}
            </h2>
            <p className="text-sm text-zinc-400 break-words">
              {isChunkError
                ? 'A module update is syncing in the development environment. Reload to refresh.'
                : this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium bg-white text-zinc-950 rounded-lg hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              Reload workspace
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
