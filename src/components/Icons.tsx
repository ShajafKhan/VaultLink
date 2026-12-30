import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Flag,
  FolderLock,
  FolderOpen,
  FolderPlus,
  KeyRound,
  LayoutGrid,
  Link2,
  List,
  Lock,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Sun,
  Trash2,
  Unlock,
  UploadCloud,
  X,
} from 'lucide-react';

interface IconProps {
  className?: string;
}

export function LockIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Lock className={className} aria-hidden="true" />;
}

export function UnlockIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Unlock className={className} aria-hidden="true" />;
}

export function FolderLockIcon({ className = 'w-4 h-4' }: IconProps) {
  return <FolderLock className={className} aria-hidden="true" />;
}

export function FolderOpenIcon({ className = 'w-4 h-4' }: IconProps) {
  return <FolderOpen className={className} aria-hidden="true" />;
}

export function FolderPlusIcon({ className = 'w-4 h-4' }: IconProps) {
  return <FolderPlus className={className} aria-hidden="true" />;
}

export function UploadIcon({ className = 'w-5 h-5' }: IconProps) {
  return <UploadCloud className={className} aria-hidden="true" />;
}

export function DownloadIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Download className={className} aria-hidden="true" />;
}

export function EyeIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Eye className={className} aria-hidden="true" />;
}

export function EyeOffIcon({ className = 'w-4 h-4' }: IconProps) {
  return <EyeOff className={className} aria-hidden="true" />;
}

export function SunIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Sun className={className} aria-hidden="true" />;
}

export function MoonIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Moon className={className} aria-hidden="true" />;
}

export function CloseIcon({ className = 'w-4 h-4' }: IconProps) {
  return <X className={className} aria-hidden="true" />;
}

export function CopyIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Copy className={className} aria-hidden="true" />;
}

export function CheckIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Check className={className} aria-hidden="true" />;
}

export function SearchIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Search className={className} aria-hidden="true" />;
}

export function TrashIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Trash2 className={className} aria-hidden="true" />;
}

export function ShareIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Share2 className={className} aria-hidden="true" />;
}

export function RefreshIcon({ className = 'w-4 h-4' }: IconProps) {
  return <RefreshCw className={className} aria-hidden="true" />;
}

export function ClockIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Clock className={className} aria-hidden="true" />;
}

export function LinkIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Link2 className={className} aria-hidden="true" />;
}

export function ShieldCheckIcon({ className = 'w-4 h-4' }: IconProps) {
  return <ShieldCheck className={className} aria-hidden="true" />;
}

export function KeyIcon({ className = 'w-4 h-4' }: IconProps) {
  return <KeyRound className={className} aria-hidden="true" />;
}

export function AlertTriangleIcon({ className = 'w-4 h-4' }: IconProps) {
  return <AlertTriangle className={className} aria-hidden="true" />;
}

export function ArrowRightIcon({ className = 'w-4 h-4' }: IconProps) {
  return <ArrowRight className={className} aria-hidden="true" />;
}

export function ExternalLinkIcon({ className = 'w-4 h-4' }: IconProps) {
  return <ExternalLink className={className} aria-hidden="true" />;
}

export function FlagIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Flag className={className} aria-hidden="true" />;
}

export function PlusIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Plus className={className} aria-hidden="true" />;
}

export function FileTextIcon({ className = 'w-4 h-4' }: IconProps) {
  return <FileText className={className} aria-hidden="true" />;
}

export function LayoutGridIcon({ className = 'w-4 h-4' }: IconProps) {
  return <LayoutGrid className={className} aria-hidden="true" />;
}

export function ListIcon({ className = 'w-4 h-4' }: IconProps) {
  return <List className={className} aria-hidden="true" />;
}

export function PencilIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Pencil className={className} aria-hidden="true" />;
}

export function FileTypeIcon({
  mimeType,
  filename,
  className = 'w-4 h-4',
}: {
  mimeType: string;
  filename: string;
  className?: string;
}) {
  const lower = mimeType.toLowerCase();
  const ext = filename.toLowerCase().split('.').pop() ?? '';

  if (lower.startsWith('image/')) {
    return <FileImage className={className} aria-hidden="true" />;
  }
  if (lower.startsWith('video/')) {
    return <FileVideo className={className} aria-hidden="true" />;
  }
  if (lower.startsWith('audio/')) {
    return <FileAudio className={className} aria-hidden="true" />;
  }
  if (['zip', 'tar', 'gz', 'rar', '7z'].includes(ext) || lower.includes('zip') || lower.includes('archive')) {
    return <FileArchive className={className} aria-hidden="true" />;
  }
  if (['csv', 'xls', 'xlsx', 'ods'].includes(ext) || lower.includes('spreadsheet')) {
    return <FileSpreadsheet className={className} aria-hidden="true" />;
  }
  if (
    ['js', 'ts', 'tsx', 'jsx', 'json', 'py', 'go', 'rs', 'html', 'css', 'sql', 'yaml', 'yml'].includes(ext) ||
    lower === 'application/json'
  ) {
    return <FileCode2 className={className} aria-hidden="true" />;
  }
  if (lower === 'application/pdf' || lower.startsWith('text/') || ['pdf', 'txt', 'md', 'doc', 'docx'].includes(ext)) {
    return <FileText className={className} aria-hidden="true" />;
  }
  return <File className={className} aria-hidden="true" />;
}
