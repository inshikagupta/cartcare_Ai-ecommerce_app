import { Component } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

/**
 * Last-resort safety net: if a component throws while rendering, show a
 * friendly screen instead of a blank page. (API errors are handled by each
 * page's error state; this catches programming errors.)
 */
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    // Visible in the browser console for debugging; no user data is sent anywhere.
    console.error('UI error caught by ErrorBoundary', error, info?.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
        <AlertTriangle className="h-10 w-10 text-amber-500" />
        <h1 className="text-xl font-semibold text-slate-900">Something went wrong on this page</h1>
        <p className="max-w-md text-sm text-slate-500">Your data is safe — nothing was submitted. Reload the page to continue.</p>
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => window.location.reload()} className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
            <RefreshCw className="h-4 w-4" /> Reload
          </button>
          <a href="/" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Go home</a>
        </div>
      </main>
    );
  }
}
