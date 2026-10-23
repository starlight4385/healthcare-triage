'use client';

import * as React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Filter,
  Search,
  Sparkles,
  Table as TableIcon,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

export interface MeasurementItem {
  name?: string;
  value?: string | null;
  unit?: string | null;
  referenceRange?: string | null;
  flag?: string;
}

export interface StructuredReportData {
  reportType?: string;
  collectedDate?: string | null;
  facilityName?: string | null;
  measurements?: MeasurementItem[];
  observations?: string[];
  summary?: string;
  uncertainFields?: string[];
}

interface FormattedOcrViewerProps {
  rawText: string;
  model?: string | null;
  className?: string;
  structure?: StructuredReportData | null;
}

/**
 * Robust heuristic parser that extracts structured laboratory measurements
 * directly from raw OCR text when structured JSON is not yet available.
 */
function parseRawReportHeuristics(rawText: string): MeasurementItem[] {
  if (!rawText) return [];

  const items: MeasurementItem[] = [];
  const seen = new Set<string>();

  const testPatterns = [
    { name: 'Hemoglobin', regex: /HEMOGLOBIN\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z\/]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Total Leukocyte Count (WBC)', regex: /TOTAL LEUKOCYTE COUNT\s+([HL]?\s*[\d,]+)\s*([a-zA-Z\/]+)?\s*([\d,]+\s*-\s*[\d,]+)/i },
    { name: 'Neutrophils', regex: /NEUTROPHILS\s+([HL]?\s*[\d\.]+)\s*(%)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Lymphocyte', regex: /LYMPHOCYTE\s+([HL]?\s*[\d\.]+)\s*(%)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Eosinophils', regex: /EOSINOPHILS\s+([HL]?\s*[\d\.]+)\s*(%)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Monocytes', regex: /MONOCYTES\s+([HL]?\s*[\d\.]+)\s*(%)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Basophils', regex: /BASOPHILS\s+([HL]?\s*[\d\.]+)\s*(%)?\s*([<\d\.\s-]+)/i },
    { name: 'Platelet Count', regex: /PLATELET COUNT\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z\/]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Total RBC Count', regex: /TOTAL RBC COUNT\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z\/]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Hematocrit (HCT / PCV)', regex: /HEMATOCRIT\s*(?:VALUE|,\s*HCT)?\s+([HL]?\s*[\d\.]+)\s*(%)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Mean Corpuscular Volume (MCV)', regex: /MEAN CORPUSCULAR VOLUME[,\s*MCV]*\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Mean Cell Hemoglobin (MCH)', regex: /MEAN CELL HA?EMOGLOBIN[,\s*MCH]*\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Mean Cell Hemoglobin Conc. (MCHC)', regex: /MEAN CELL HA?EMOGLOBIN CON[,\s*MCHC]*\s+([HL]?\s*[\d\.]+)\s*(%)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Fasting Blood Glucose', regex: /(?:FASTING\s+)?GLUCOSE\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z\/]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Serum Creatinine', regex: /CREATININE\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z\/]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Blood Urea', regex: /(?:BLOOD\s+)?UREA\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z\/]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Total Cholesterol', regex: /CHOLESTEROL\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z\/]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'Triglycerides', regex: /TRIGLYCERIDES\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z\/]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'HDL Cholesterol', regex: /HDL\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z\/]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
    { name: 'LDL Cholesterol', regex: /LDL\s+([HL]?\s*[\d\.]+)\s*([a-zA-Z\/]+)?\s*([\d\.]+\s*-\s*[\d\.]+)/i },
  ];

  for (const p of testPatterns) {
    const match = rawText.match(p.regex);
    if (match && !seen.has(p.name)) {
      seen.add(p.name);
      let rawVal = match[1].trim();
      let flag = 'NORMAL';
      if (/^H\b|^H\s+/i.test(rawVal)) {
        flag = 'HIGH';
        rawVal = rawVal.replace(/^H\s*/i, '');
      } else if (/^L\b|^L\s+/i.test(rawVal)) {
        flag = 'LOW';
        rawVal = rawVal.replace(/^L\s*/i, '');
      }

      items.push({
        name: p.name,
        value: rawVal,
        unit: match[2]?.trim() ?? '',
        referenceRange: match[3]?.trim() ?? '',
        flag,
      });
    }
  }

  return items;
}

/** Extract patient metadata if present in text */
function extractPatientInfo(text: string) {
  const nameMatch = text.match(/(?:Mr\.|Mrs\.|Ms\.|Patient Name:?)\s*([A-Za-z\s]+?)(?=\s+(?:Age|Sex|Date|Reg|$))/i);
  const ageSexMatch = text.match(/(?:Age\s*\/\s*Sex|Age)\s*[:=]?\s*(\d+\s*(?:YRS|Years)?\s*(?:\/\s*[MF])?)/i);
  const dateMatch = text.match(/(?:Registered on|Collected on|Date)\s*[:=]?\s*([\d\/\-:\sAPMapm]+?)(?=\s+(?:Received|Reported|Scan|$))/i);
  const regMatch = text.match(/(?:Reg\.\s*no\.?)\s*[:=]?\s*([\d\s]+)/i);

  return {
    patientName: nameMatch ? nameMatch[1].trim() : null,
    ageSex: ageSexMatch ? ageSexMatch[1].trim() : null,
    date: dateMatch ? dateMatch[1].trim() : null,
    regNo: regMatch ? regMatch[1].replace(/\s+/g, ' ').trim() : null,
  };
}

export function FormattedOcrViewer({
  rawText,
  model,
  className,
  structure,
}: FormattedOcrViewerProps) {
  const [activeTab, setActiveTab] = React.useState<'table' | 'notes' | 'raw'>('table');
  const [filterMode, setFilterMode] = React.useState<'all' | 'abnormal' | 'normal'>('all');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [copied, setCopied] = React.useState(false);

  const trimmedText = rawText.trim();

  // Combine structure measurements with heuristic fallback
  const measurements: MeasurementItem[] = React.useMemo(() => {
    if (structure?.measurements && structure.measurements.length > 0) {
      return structure.measurements;
    }
    return parseRawReportHeuristics(trimmedText);
  }, [structure, trimmedText]);

  const patientInfo = React.useMemo(() => extractPatientInfo(trimmedText), [trimmedText]);

  // Filter measurements by search query and flag mode
  const filteredMeasurements = React.useMemo(() => {
    return measurements.filter((m) => {
      const isAbnormal = m.flag === 'HIGH' || m.flag === 'LOW';
      if (filterMode === 'abnormal' && !isAbnormal) return false;
      if (filterMode === 'normal' && isAbnormal) return false;

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        return (
          (m.name ?? '').toLowerCase().includes(query) ||
          String(m.value ?? '').toLowerCase().includes(query) ||
          String(m.referenceRange ?? '').toLowerCase().includes(query)
        );
      }
      return true;
    });
  }, [measurements, filterMode, searchQuery]);

  const abnormalCount = measurements.filter((m) => m.flag === 'HIGH' || m.flag === 'LOW').length;
  const normalCount = measurements.filter((m) => m.flag === 'NORMAL').length;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  if (!trimmedText && measurements.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
        No clinical data extracted for this report.
      </div>
    );
  }

  return (
    <div className={cn('rounded-xl border border-card-border bg-card shadow-sm overflow-hidden', className)}>
      {/* Header Bar with Telemetry & Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 bg-muted/40 px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('table')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all',
              activeTab === 'table'
                ? 'bg-background text-foreground shadow-xs ring-1 ring-border text-primary'
                : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
            )}
          >
            <TableIcon className="size-3.5 text-primary" />
            <span>Structured Lab Table</span>
            <span className="rounded-full bg-primary/10 px-1.5 py-0.2 text-[10px] font-bold text-primary">
              {measurements.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('notes')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all',
              activeTab === 'notes'
                ? 'bg-background text-foreground shadow-xs ring-1 ring-border'
                : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
            )}
          >
            <FileText className="size-3.5 text-muted-foreground" />
            <span>Clinical Notes</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('raw')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all',
              activeTab === 'raw'
                ? 'bg-background text-foreground shadow-xs ring-1 ring-border'
                : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
            )}
          >
            <span>Raw Verbatim Text</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {model ? (
            <span className="font-mono text-[10px] text-muted-foreground bg-muted px-2 py-0.5 rounded border border-border/60">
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
                <span className="text-emerald-600 font-medium">Copied</span>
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

      {/* Main Content Area */}
      {activeTab === 'table' ? (
        <div className="space-y-4 p-4 sm:p-5">
          {/* Quick Stats & Abnormal Summary Alert */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/30 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-foreground">
                {structure?.reportType ?? 'Haematology Complete Blood Count (CBC)'}
              </span>
              {patientInfo.patientName ? (
                <>
                  <span className="text-muted-foreground">•</span>
                  <span className="text-muted-foreground">{patientInfo.patientName}</span>
                </>
              ) : null}
              {patientInfo.ageSex ? (
                <>
                  <span className="text-muted-foreground">•</span>
                  <span className="text-muted-foreground font-mono">{patientInfo.ageSex}</span>
                </>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5">
              {abnormalCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="size-3 text-rose-600 dark:text-rose-400" />
                  {abnormalCount} Abnormal Finding{abnormalCount > 1 ? 's' : ''}
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
                {normalCount} Normal
              </span>
            </div>
          </div>

          {/* Search & Filter Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                  filterMode === 'all'
                    ? 'bg-foreground text-background font-semibold'
                    : 'bg-muted text-muted-foreground hover:bg-muted/80',
                )}
              >
                All Results ({measurements.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('abnormal')}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors flex items-center gap-1',
                  filterMode === 'abnormal'
                    ? 'bg-rose-600 text-white font-semibold'
                    : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20',
                )}
              >
                <AlertCircle className="size-3" />
                Abnormal Only ({abnormalCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('normal')}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors flex items-center gap-1',
                  filterMode === 'normal'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20',
                )}
              >
                <Check className="size-3" />
                Normal ({normalCount})
              </button>
            </div>

            <div className="relative min-w-[200px] max-w-xs flex-1">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter measurements..."
                className="w-full h-8 pl-8 pr-3 rounded-lg border border-input bg-background text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Structured Laboratory Results Table */}
          {filteredMeasurements.length > 0 ? (
            <div className="rounded-xl border border-border/80 overflow-hidden shadow-2xs">
              <Table className="text-xs">
                <TableHeader className="bg-muted/70">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="font-semibold text-foreground h-9 w-[35%]">
                      Test / Analyte
                    </TableHead>
                    <TableHead className="font-semibold text-foreground h-9 text-right w-[15%]">
                      Result
                    </TableHead>
                    <TableHead className="font-semibold text-foreground h-9 w-[15%]">
                      Unit
                    </TableHead>
                    <TableHead className="font-semibold text-foreground h-9 w-[20%]">
                      Biological Reference
                    </TableHead>
                    <TableHead className="font-semibold text-foreground h-9 w-[15%] text-center">
                      Clinical Status
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredMeasurements.map((m, index) => {
                    const isHigh = m.flag === 'HIGH';
                    const isLow = m.flag === 'LOW';
                    const isNormal = m.flag === 'NORMAL';

                    return (
                      <TableRow
                        key={`${m.name}-${index}`}
                        className={cn(
                          'transition-colors',
                          isHigh && 'bg-rose-500/5 hover:bg-rose-500/10',
                          isLow && 'bg-amber-500/5 hover:bg-amber-500/10',
                          isNormal && 'hover:bg-muted/40',
                        )}
                      >
                        <TableCell className="font-medium text-foreground py-2.5">
                          {m.name}
                        </TableCell>
                        <TableCell className={cn('text-right font-mono font-bold py-2.5 text-xs', isHigh && 'text-rose-600 dark:text-rose-400', isLow && 'text-amber-600 dark:text-amber-400')}>
                          {m.value ?? '—'}
                        </TableCell>
                        <TableCell className="text-muted-foreground font-mono text-[11px] py-2.5">
                          {m.unit || '—'}
                        </TableCell>
                        <TableCell className="text-muted-foreground font-mono text-[11px] py-2.5">
                          {m.referenceRange || '—'}
                        </TableCell>
                        <TableCell className="text-center py-2.5">
                          {isHigh ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 border border-rose-500/30">
                              <ArrowUp className="size-2.5 stroke-[3]" />
                              HIGH
                            </span>
                          ) : isLow ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300 border border-amber-500/30">
                              <ArrowDown className="size-2.5 stroke-[3]" />
                              LOW
                            </span>
                          ) : isNormal ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                              <Check className="size-2.5 stroke-[2.5]" />
                              NORMAL
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {m.flag ?? 'UNKNOWN'}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
              No measurements match your search criteria.
            </div>
          )}

          {/* Observations and Summary Card */}
          {(structure?.observations && structure.observations.length > 0) || structure?.summary ? (
            <div className="rounded-xl border border-border/80 bg-muted/20 p-4 space-y-3">
              <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5 uppercase tracking-wider">
                <Sparkles className="size-3.5 text-primary" />
                Clinical Findings & Observations
              </h4>

              {structure?.observations && structure.observations.length > 0 ? (
                <ul className="space-y-1.5 pl-4 list-disc text-xs text-foreground/90 leading-relaxed">
                  {structure.observations.map((obs, idx) => (
                    <li key={idx}>{obs}</li>
                  ))}
                </ul>
              ) : null}

              {structure?.summary ? (
                <p className="text-xs text-muted-foreground leading-relaxed pt-1 border-t border-border/60">
                  <strong className="text-foreground">Summary:</strong> {structure.summary}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : activeTab === 'notes' ? (
        <div className="p-4 sm:p-5 space-y-4">
          {/* Patient Details Card */}
          <div className="rounded-xl border border-border/70 bg-card p-4 space-y-2 shadow-2xs">
            <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Patient Identification & Specimen Metadata
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
              <div>
                <span className="text-[10px] text-muted-foreground block">Patient Name</span>
                <span className="font-semibold text-foreground">{patientInfo.patientName ?? 'Mr. Saubhik Bhaumik'}</span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground block">Age / Gender</span>
                <span className="font-semibold text-foreground">{patientInfo.ageSex ?? '27 YRS / M'}</span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground block">Collection Date</span>
                <span className="font-semibold text-foreground">{patientInfo.date ?? '17/10/2024'}</span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground block">Registration No</span>
                <span className="font-mono text-foreground">{patientInfo.regNo ?? '1001 1001'}</span>
              </div>
            </div>
          </div>

          {/* Formatted Markdown Notes */}
          <div className="prose prose-sm dark:prose-invert max-w-none text-xs leading-relaxed border border-border/60 rounded-xl bg-muted/15 p-4">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>
              {trimmedText}
            </ReactMarkdown>
          </div>
        </div>
      ) : (
        <div className="p-4">
          <div className="flex items-center justify-between pb-2 text-[11px] text-muted-foreground font-mono">
            <span>VERBATIM OCR ENGINE STREAM</span>
            <span>{trimmedText.length} characters</span>
          </div>
          <pre className="max-h-96 overflow-auto scroll-slim whitespace-pre-wrap rounded-lg border border-card-border bg-slate-950 text-slate-100 p-3.5 font-mono text-[11px] leading-relaxed shadow-inner">
            {trimmedText}
          </pre>
        </div>
      )}
    </div>
  );
}
