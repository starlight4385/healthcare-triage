'use client';

import * as React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  Search,
  Sparkles,
  Table as TableIcon,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface FormattedOcrViewerProps {
  rawText: string;
  model?: string | null;
  className?: string;
}

/**
 * Cleanly format and highlight medical lab markdown from OCR engines.
 * Converts markdown tables, headers, and flags (H/L/High/Low) into high-fidelity
 * interactive clinical UI.
 */
export function FormattedOcrViewer({
  rawText,
  model,
  className,
}: FormattedOcrViewerProps) {
  const [activeTab, setActiveTab] = React.useState<'formatted' | 'raw'>('formatted');
  const [copied, setCopied] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');

  const trimmedText = rawText.trim();

  // Scan text for obvious abnormal flags (e.g. "L 18", "H 35.7", "HIGH", "LOW")
  const abnormalMatches = React.useMemo(() => {
    if (!trimmedText) return [];
    const lines = trimmedText.split('\n');
    const flags: { label: string; line: string }[] = [];

    for (const line of lines) {
      // Matches "| NEUTROPHILS | 79 | ...", "| LYMPHOCYTE | L 18 | ..."
      if (line.includes('|')) {
        const parts = line.split('|').map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
          const testName = parts[0].replace(/\*\*/g, '');
          const val = parts[1];
          if (/^([HL]\s+\d|\b(HIGH|LOW|ABNORMAL)\b)/i.test(val)) {
            flags.push({ label: testName, line: `${testName}: ${val}` });
          }
        }
      }
    }
    return flags;
  }, [trimmedText]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  if (!trimmedText) {
    return (
      <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
        No text has been extracted for this report.
      </div>
    );
  }

  return (
    <div className={cn('rounded-xl border border-card-border bg-card shadow-xs overflow-hidden', className)}>
      {/* Top Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/70 bg-muted/40 px-3.5 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('formatted')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all',
              activeTab === 'formatted'
                ? 'bg-background text-foreground shadow-xs ring-1 ring-border'
                : 'text-muted-foreground hover:bg-background/50 hover:text-foreground',
            )}
          >
            <TableIcon className="size-3.5 text-primary" />
            Formatted View
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('raw')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all',
              activeTab === 'raw'
                ? 'bg-background text-foreground shadow-xs ring-1 ring-border'
                : 'text-muted-foreground hover:bg-background/50 hover:text-foreground',
            )}
          >
            <FileText className="size-3.5 text-muted-foreground" />
            Raw Verbatim Text
          </button>
        </div>

        <div className="flex items-center gap-2">
          {model ? (
            <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline-block">
              {model}
            </span>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopy}
            className="h-7 gap-1 px-2.5 text-[11px]"
            title="Copy extracted text to clipboard"
          >
            {copied ? (
              <>
                <Check className="size-3 text-emerald-600" />
                <span className="text-emerald-600">Copied!</span>
              </>
            ) : (
              <>
                <Copy className="size-3" />
                <span>Copy text</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Abnormal Findings Quick Banner */}
      {abnormalMatches.length > 0 && activeTab === 'formatted' ? (
        <div className="border-b border-amber-200/60 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="font-semibold">Abnormal flags detected:</span>
            <div className="flex flex-wrap gap-1.5">
              {abnormalMatches.map((m, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center rounded-md bg-amber-100/90 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                >
                  {m.line}
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Main View Area */}
      {activeTab === 'formatted' ? (
        <div className="p-4 sm:p-5">
          <div className="prose prose-sm dark:prose-invert max-w-none space-y-3 text-xs leading-relaxed">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                // Enhanced Markdown Tables
                table: ({ node, ...props }) => (
                  <div className="my-3 overflow-x-auto rounded-xl border border-border/80 bg-card shadow-2xs">
                    <table className="w-full border-collapse text-left text-xs" {...props} />
                  </div>
                ),
                thead: ({ node, ...props }) => (
                  <thead className="border-b border-border bg-muted/60 text-[11px] font-bold uppercase tracking-wider text-muted-foreground" {...props} />
                ),
                th: ({ node, ...props }) => (
                  <th className="px-3.5 py-2 font-semibold text-foreground whitespace-nowrap" {...props} />
                ),
                tr: ({ node, ...props }) => (
                  <tr className="border-b border-border/40 transition-colors last:border-b-0 hover:bg-muted/30" {...props} />
                ),
                td: ({ node, children, ...props }) => {
                  const text = String(children ?? '').trim();
                  // Detect values starting with "H " or "L " or out of range flags
                  const isHigh = /^H\s+\d/i.test(text) || text === 'HIGH';
                  const isLow = /^L\s+\d/i.test(text) || text === 'LOW';

                  return (
                    <td
                      className={cn(
                        'px-3.5 py-2 align-middle text-xs',
                        isHigh && 'bg-red-500/10 font-bold text-red-600 dark:text-red-400',
                        isLow && 'bg-amber-500/10 font-bold text-amber-600 dark:text-amber-400',
                      )}
                      {...props}
                    >
                      {isHigh || isLow ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className={cn(
                              'inline-flex size-4 items-center justify-center rounded text-[10px] font-black',
                              isHigh
                                ? 'bg-red-600 text-white'
                                : 'bg-amber-500 text-white',
                            )}
                          >
                            {isHigh ? 'H' : 'L'}
                          </span>
                          <span>{text.replace(/^[HL]\s+/i, '')}</span>
                        </span>
                      ) : (
                        children
                      )}
                    </td>
                  );
                },

                // Styled Headings
                h1: ({ node, ...props }) => (
                  <h1 className="mt-4 mb-2 border-b border-border/60 pb-1.5 text-base font-bold text-foreground first:mt-0" {...props} />
                ),
                h2: ({ node, ...props }) => (
                  <h2 className="mt-4 mb-2 flex items-center gap-1.5 text-sm font-bold tracking-tight text-primary" {...props} />
                ),
                h3: ({ node, ...props }) => (
                  <h3 className="mt-3 mb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground" {...props} />
                ),

                // Paragraphs & Lists
                p: ({ node, ...props }) => (
                  <p className="my-1.5 text-xs leading-relaxed text-foreground/90" {...props} />
                ),
                ul: ({ node, ...props }) => (
                  <ul className="my-2 list-disc space-y-1 pl-5 text-xs" {...props} />
                ),
                ol: ({ node, ...props }) => (
                  <ol className="my-2 list-decimal space-y-1 pl-5 text-xs" {...props} />
                ),
                li: ({ node, ...props }) => <li className="text-xs" {...props} />,

                // Blockquotes & Notes
                blockquote: ({ node, ...props }) => (
                  <blockquote className="my-3 border-l-2 border-primary/50 bg-muted/40 p-2.5 text-xs italic text-muted-foreground rounded-r-lg" {...props} />
                ),

                // Dividers
                hr: () => <hr className="my-3.5 border-border/60" />,

                // Code/inline text
                code: ({ node, ...props }) => (
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground" {...props} />
                ),
              }}
            >
              {trimmedText}
            </ReactMarkdown>
          </div>
        </div>
      ) : (
        <div className="p-3.5">
          <pre className="max-h-96 overflow-auto scroll-slim whitespace-pre-wrap rounded-lg border border-card-border bg-muted/20 p-3 font-mono text-[11px] leading-relaxed text-foreground/90 shadow-2xs">
            {trimmedText}
          </pre>
        </div>
      )}
    </div>
  );
}
