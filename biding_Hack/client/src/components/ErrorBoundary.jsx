import { Component } from 'react';
import { RotateCcw } from 'lucide-react';
import BrandMark from './BrandMark';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(error, info) {
    console.error('[UI] Uncaught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-canvas p-6 text-ink">
          <div className="panel max-w-md w-full p-8 space-y-5">
            <BrandMark size={32} />
            <div className="space-y-1.5">
              <h1 className="font-display text-xl font-semibold text-ink">Display interrupted</h1>
              <p className="text-sm text-muted leading-relaxed">{this.state.message}</p>
            </div>
            <button
              onClick={() => window.location.reload()}
              className="btn-brass inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm"
            >
              <RotateCcw className="h-4 w-4" />
              Reload session
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
