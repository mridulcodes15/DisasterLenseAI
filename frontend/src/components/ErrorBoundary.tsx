import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
  componentName?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(`Uncaught error in ${this.props.componentName || 'component'}:`, error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            padding: '2rem',
            margin: '1rem',
            background: 'var(--bg-surface)',
            border: '1px solid var(--risk-critical)',
            borderRadius: '8px',
            color: 'var(--text-primary)',
            boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
            <AlertTriangle size={24} style={{ color: 'var(--risk-critical)' }} />
            <div>
              <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700 }}>
                DisasterLense AI — {this.props.componentName || 'Dashboard'} Error
              </h2>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                A component error occurred during rendering. The command centre remains active.
              </p>
            </div>
          </div>

          <div
            style={{
              background: 'var(--bg-primary)',
              padding: '0.875rem',
              borderRadius: '4px',
              fontFamily: 'monospace',
              fontSize: '0.75rem',
              color: 'var(--risk-critical)',
              marginBottom: '1rem',
              maxHeight: '200px',
              overflowY: 'auto',
              whiteSpace: 'pre-wrap',
            }}
          >
            {this.state.error?.toString() || 'Unknown runtime exception'}
            {this.state.errorInfo?.componentStack && (
              <div style={{ marginTop: '0.5rem', color: 'var(--text-secondary)' }}>
                {this.state.errorInfo.componentStack}
              </div>
            )}
          </div>

          <button
            className="btn btn-primary"
            onClick={this.handleRetry}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1rem' }}
          >
            <RefreshCw size={14} />
            Retry Component
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
