import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './ui/button';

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
            <h1 className="text-xl font-semibold">This screen stopped responding</h1>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              An unexpected error interrupted this view. No passphrases or encryption keys were stored. Reload or return to create a new vault.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button onClick={() => window.location.assign('/new')}>
                Return to VaultLink
              </Button>
              <Button variant="outline" onClick={() => window.location.reload()}>
                Reload page
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
