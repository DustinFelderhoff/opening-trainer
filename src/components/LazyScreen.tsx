import {
  Component,
  Suspense,
  lazy,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";

interface BoundaryProps {
  onRetry: () => void;
  onBack: () => void;
  children: ReactNode;
}

class ChunkBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <div
        role="alert"
        className="rounded-3xl border border-brick/20 bg-brick-soft p-6 text-center"
      >
        <h1 className="font-display text-2xl font-semibold text-ink">
          Couldn't load this screen
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          Check your connection and try again.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={this.props.onBack}
            className="min-h-12 rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink hover:bg-paper"
          >
            Back
          </button>
          <button
            type="button"
            onClick={this.props.onRetry}
            className="min-h-12 rounded-2xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }
}

interface LazyScreenProps<P extends object> {
  load: () => Promise<{ default: ComponentType<P> }>;
  fallback: ReactNode;
  onBack: () => void;
  render: (Screen: ComponentType<P>) => ReactNode;
}

/** Lazy screen loader with a retryable error boundary so chunk failures never blank the app. */
export function LazyScreen<P extends object>({
  load,
  fallback,
  onBack,
  render,
}: LazyScreenProps<P>) {
  const [attempt, setAttempt] = useState(0);
  const Screen = useMemo(() => lazy(load), [load, attempt]);
  return (
    <ChunkBoundary
      key={attempt}
      onRetry={() => setAttempt((current) => current + 1)}
      onBack={onBack}
    >
      <Suspense fallback={fallback}>{render(Screen)}</Suspense>
    </ChunkBoundary>
  );
}
