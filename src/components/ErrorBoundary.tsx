import { Component, type ErrorInfo, type ReactNode } from 'react';
import { log } from '../services/diagnostics/logger';
import { saveDiagnosticReport } from '../screens/settings/diagnosticsActions';

interface State {
  reference: string | null;
  message: string;
  saved: string | null;
}

/** Last line of defence: a render error is logged and shown with its reference instead of a blank view. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { reference: null, message: '', saved: null };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    const reference = log('FATAL', 'ui', 'The Fidelis view stopped with an error', { error, context: { component: info.componentStack?.trim().split('\n')[0]?.trim() } });
    this.setState({ reference });
  }

  render(): ReactNode {
    if (this.state.reference === null && !this.state.message) return this.props.children;
    return (
      <div className="fatal-error" role="alert">
        <h1>Fidelis stopped with an error</h1>
        <p>{this.state.message}</p>
        <p>
          Error reference: <code>{this.state.reference ?? '…'}</code>. The error is in the diagnostic log; no project file was changed.
        </p>
        <div className="fatal-error-actions">
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload Fidelis
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() =>
              void saveDiagnosticReport({})
                .then((where) => this.setState({ saved: where }))
                .catch((error: unknown) => this.setState({ saved: `Not saved: ${error instanceof Error ? error.message : String(error)}` }))
            }
          >
            Export diagnostic report
          </button>
        </div>
        {this.state.saved && <p className="muted small">{this.state.saved}</p>}
      </div>
    );
  }
}
