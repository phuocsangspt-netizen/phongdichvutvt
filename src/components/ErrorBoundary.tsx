import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  sectionName?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Đã xảy ra lỗi không mong muốn.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(
      `ErrorBoundary${this.props.sectionName ? ` (${this.props.sectionName})` : ''} caught:`,
      error,
      info
    );
  }

  handleRetrySection = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      let friendlyMsg = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage);
        if (parsed?.error) {
          friendlyMsg = `Lỗi quyền truy cập dữ liệu (${parsed.operationType} ${parsed.path || ''}): ${parsed.error}`;
        }
      } catch {
        // Keep original message
      }

      const isSection = Boolean(this.props.sectionName);

      return (
        <div
          className={
            isSection
              ? 'w-full py-12 px-4 flex items-center justify-center'
              : 'min-h-screen bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6 transition-colors duration-200'
          }
        >
          <div className="max-w-md w-full bg-white dark:bg-[#111827] border border-red-200 dark:border-red-500/40 rounded-2xl p-6 space-y-4 text-center shadow-sm dark:shadow-2xl">
            <div className="w-12 h-12 mx-auto rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 flex items-center justify-center text-red-600 dark:text-red-400">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {isSection
                ? `Sự cố hiển thị tại mục ${this.props.sectionName}`
                : 'Sự cố kết nối hoặc phân quyền'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 break-words leading-relaxed">
              {friendlyMsg}
            </p>
            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              {isSection && (
                <button
                  type="button"
                  onClick={this.handleRetrySection}
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Thử lại khu vực này</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className={
                  isSection
                    ? 'px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl inline-flex items-center gap-2 cursor-pointer transition-colors'
                    : 'px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-2 cursor-pointer transition-colors'
                }
              >
                <RefreshCw className="w-4 h-4" />
                <span>Tải lại trang</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
