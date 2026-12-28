import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('VaultLink UI error:', error.message, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen flex items-center justify-center px-6"
          style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
        >
          <div className="max-w-md space-y-4">
            <h1 className="text-xl font-semibold">Something went wrong</h1>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              An unexpected error interrupted this screen. No passphrases or encryption keys were stored.
            </p>
            <button
              type="button"
              onClick={() => window.location.assign('/')}
              className="btn-transition px-4 min-h-[44px] radius-token text-sm font-medium"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-fg)',
              }}
            >
              Return Home
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
