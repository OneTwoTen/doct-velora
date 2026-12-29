import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children?: ReactNode;
  nonce: string;
}
interface State {
  hasError: boolean;
}

/**
 * Post-stream error fallback for React 19 renderToReadableStream.
 * Pre-flight status decisions happen in render.tsx BEFORE streaming begins;
 * this boundary only handles errors thrown mid-stream and never renders stack
 * traces or env values (Constitution Principle VI, ADR-04).
 */
export class SsrErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Telemetry hook (no stack/env emission into HTML).
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main>
          <h1>Render fallback</h1>
          <p>Content could not be rendered.</p>
        </main>
      );
    }
    return this.props.children;
  }
}
