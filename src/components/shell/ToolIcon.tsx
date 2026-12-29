import {
  AlignLeft, Archive, ArrowUpDown, BookOpen, BookOpenText, Bookmark, Braces, Code, Combine, Contrast, Crop, FileOutput, FileText, Files, GitCompare, Globe,
  GraduationCap, Grid2x2, Hash, Image, ImagePlus, Images, Languages, Layers, LayoutGrid, Lock, LockOpen, MessageSquare, Minimize2, PanelTop, PencilLine,
  Presentation, ReceiptText, RotateCw, Scale, Scaling, ScanSearch, ScanText, Shapes, Sheet, Signature, SquareDashed, SquareSplitVertical, Stamp, Table, Tag,
  TextCursorInput, Trash2, Wrench, type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  AlignLeft, Archive, ArrowUpDown, BookOpen, BookOpenText, Bookmark, Braces, Code, Combine, Contrast, Crop, FileOutput, FileText, Files, GitCompare, Globe,
  GraduationCap, Grid2x2, Hash, Image, ImagePlus, Images, Languages, Layers, LayoutGrid, Lock, LockOpen, MessageSquare, Minimize2, PanelTop, PencilLine,
  Presentation, ReceiptText, RotateCw, Scale, Scaling, ScanSearch, ScanText, Shapes, Sheet, Signature, SquareDashed, SquareSplitVertical, Stamp, Table, Tag,
  TextCursorInput, Trash2, Wrench,
};
export function ToolIcon({ name, className }: { name: string; className?: string }) {
  const I = ICONS[name] ?? FileText;
  return <I aria-hidden className={className} strokeWidth={1.75} />;
}
