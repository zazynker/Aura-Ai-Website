import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  headerActions?: React.ReactNode;
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  dismissible?: boolean;
  compact?: boolean;
}

export const Modal: React.FC<ModalProps> = ({ isOpen, onClose, title, children, footer, headerActions, className = '', size = 'md', dismissible = true, compact = false }) => {
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (dismissible && e.key === 'Escape') onClose();
    };
    if (isOpen) window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [dismissible, isOpen, onClose]);

  if (!isOpen) return null;

  const sizeClass = {
    sm: 'max-w-sm',
    md: 'max-w-lg',
    lg: 'max-w-4xl',
    xl: 'max-w-6xl',
  }[size];

  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center ${compact ? 'p-2 sm:p-4' : 'p-4'}`}>
      <div 
        className="absolute inset-0 bg-slate-900/40 dark:bg-black/60 backdrop-blur-sm transition-opacity" 
        onClick={dismissible ? onClose : undefined}
      />
      <div className={`relative w-full ${sizeClass} glass-panel rounded-2xl shadow-2xl animate-in zoom-in-95 duration-200 overflow-hidden ${compact ? 'flex max-h-[calc(100dvh-1rem)] flex-col sm:max-h-[calc(100dvh-2rem)]' : ''} ${className}`}>
        <div className={`flex items-center justify-between border-b border-slate-200/50 dark:border-white/10 ${compact ? 'shrink-0 px-4 py-2.5' : 'p-4'}`}>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{title}</h3>
          {headerActions || (dismissible ? (
            <button onClick={onClose} className="p-1 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 transition-colors">
              <X className="w-5 h-5 text-slate-500 dark:text-slate-400" />
            </button>
          ) : <span className="w-7" aria-hidden="true" />)}
        </div>
        <div 
          className={compact ? 'min-h-0 flex-1 overflow-y-auto p-3 sm:p-4' : 'p-6 max-h-[70vh] overflow-y-auto'}
          style={{
            scrollbarWidth: 'thin',
            scrollbarColor: '#94a3b8 transparent'
          }}
        >
          {children}
        </div>
        {footer && (
          <div className={`shrink-0 border-t border-slate-200/50 bg-slate-50 dark:border-white/10 dark:bg-slate-800/50 ${compact ? 'px-3 py-2.5' : 'p-4'}`}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
