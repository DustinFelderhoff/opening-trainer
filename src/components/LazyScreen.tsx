import {
  Component,
  Suspense,
  lazy,
  useMemo,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from "react";

function isChunkLoadError(error: unknown): boolean {
  const text =
    error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  return /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError/i.test(
    text,
  );
}

interface BoundaryProps {
  onBack: () => void;
  children: ReactNode;
}

class ChunkBoundary extends Component<
  BoundaryProps,
  { failed: boolean; chunkError: boolean }
> {
  state = { failed: false, chunkError: false };

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, chunkError: isChunkLoadError(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("Screen failed", error, info);
  }

  render() {
    if (!this.state.failed) {
      return this.props.children;
    }
    const chunkError = this.state.chunkError;
    return (
      <div
        role="alert"
        className="rounded-3xl border border-brick/20 bg-brick-soft p-6 text-center"
      >
        <h1 className="font-display text-2xl font-semibold text-ink">
          {chunkError ? "Couldn't load this screen" : "Something went wrong"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          {chunkError
            ? "Check your connection and try again."
            : "Reload the app to try again."}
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
            onClick={() => window.location.reload()}
            className="min-h-12 rounded-2xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light"
          >
            {chunkError ? "Retry" : "Reload"}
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

/** Lazy screen loader with an error boundary so chunk failures never blank the app. */
export function LazyScreen<P extends object>({
  load,
  fallback,
  onBack,
  render,
}: LazyScreenProps<P>) {
  const Screen = useMemo(() => lazy(load), [load]);
  return (
    <ChunkBoundary onBack={onBack}>
      <Suspense fallback={fallback}>{render(Screen)}</Suspense>
    </ChunkBoundary>
  );
}
