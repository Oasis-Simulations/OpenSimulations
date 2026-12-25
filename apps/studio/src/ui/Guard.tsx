import { Component, type ReactNode } from 'react';
import { Button } from './Button';

interface Props {
  children: ReactNode;
  /** a change of this tries again by itself, for instance another item or another document */
  reset?: unknown;
  /** what failed, for the message: "This panel" */
  what: string;
  fallback?(reason: string, retry: () => void): ReactNode;
  onFail?(): void;
}

/** A part of the page that fails says so in its own place, and the rest goes on. */
export class Guard extends Component<Props, { reason: string | null }> {
  override state: { reason: string | null } = { reason: null };
  static getDerivedStateFromError(e: unknown) {
    return { reason: e instanceof Error && e.message ? e.message.replace(/[.\s]+$/, '') : 'no reason was given' };
  }
  override componentDidCatch(e: unknown) {
    console.error(`${this.props.what} failed.`, e);
    this.props.onFail?.();
  }
  override componentDidUpdate(before: Props) {
    if (this.state.reason !== null && before.reset !== this.props.reset) this.setState({ reason: null });
  }
  override render() {
    const { reason } = this.state;
    if (reason === null) return this.props.children;
    const retry = () => this.setState({ reason: null });
    return (
      this.props.fallback?.(reason, retry) ?? (
        <div className="guard" role="alert">
          <p>
            <b>{this.props.what} could not be shown.</b> The reason: {reason}. The rest of the page still works.
          </p>
          <Button kind="line" icon="reset" onClick={retry}>
            Try again
          </Button>
        </div>
      )
    );
  }
}
