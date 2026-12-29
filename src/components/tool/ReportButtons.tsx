'use client';
import { FileText, Table } from 'lucide-react';
import type { ReportFile } from '@/lib/engine/report';
import { useApp } from '@/components/shell/Providers';
import { download } from './common';

/** What a report says about the final check. */
export const checkWords = (kept: boolean) => (kept ? 'Passed. Some marked words were left on purpose.' : 'Passed. No marked words found.');

export function ReportButtons({ files }: { files: ReportFile[] }) {
  const { toast } = useApp();
  const get = async (kind: 'reportPdf' | 'reportCsv') => { try { download(await (await import('@/lib/engine/report'))[kind](files)); } catch (e) { console.error(e); toast('The report couldn’t be made.', 'bad'); } };
  return (
    <div data-testid="report">
      <h3 className="mb-1 text-base">Redaction report</h3>
      <p className="mb-2 text-[.9375rem] text-soft">Lists the pages, kinds of detail and check results. It never includes the private words, but it does show file names.</p>
      <div className="flex flex-wrap gap-2"><button className="btn btn-sm" onClick={() => get('reportPdf')}><FileText />Report as PDF</button><button className="btn btn-sm" onClick={() => get('reportCsv')}><Table />Report as CSV</button></div>
    </div>
  );
}
