import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}
interface State {
  failed: boolean;
}

export class ChunkErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Keep implementation details and record contents out of the recovery UI.
  }

  render() {
    if (this.state.failed) {
      return (
        <section className="surface loading" role="alert">
          <h2>This page could not be opened</h2>
          <p>
            Your saved data is unchanged. Check your connection if you use the
            shared workspace, then reload TA-DA to try again.
          </p>
          <button
            className="button secondary"
            type="button"
            onClick={() => window.location.reload()}
          >
            Reload TA-DA
          </button>
        </section>
      );
    }
    return this.props.children;
  }
}
