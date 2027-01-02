import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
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
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Flag,
  Folder,
  FolderInput,
  FolderLock,
  FolderOpen,
  FolderPlus,
  History,
  KeyRound,
  LayoutGrid,
  Link2,
  List,
  Lock,
  LogIn,
  Maximize2,
  Minimize2,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Sun,
  Trash2,
  Undo2,
  Unlock,
  UploadCloud,
  UserPlus,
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

export function LogInIcon({ className = 'w-4 h-4' }: IconProps) {
  return <LogIn className={className} aria-hidden="true" />;
}

export function UserPlusIcon({ className = 'w-4 h-4' }: IconProps) {
  return <UserPlus className={className} aria-hidden="true" />;
}

export function ActivityIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Activity className={className} aria-hidden="true" />;
}

export function ChevronLeftIcon({ className = 'w-4 h-4' }: IconProps) {
  return <ChevronLeft className={className} aria-hidden="true" />;
}

export function ChevronRightIcon({ className = 'w-4 h-4' }: IconProps) {
  return <ChevronRight className={className} aria-hidden="true" />;
}

export function FilePlusIcon({ className = 'w-4 h-4' }: IconProps) {
  return <FilePlus2 className={className} aria-hidden="true" />;
}

export function FolderIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Folder className={className} aria-hidden="true" />;
}

export function FolderInputIcon({ className = 'w-4 h-4' }: IconProps) {
  return <FolderInput className={className} aria-hidden="true" />;
}

export function HistoryIcon({ className = 'w-4 h-4' }: IconProps) {
  return <History className={className} aria-hidden="true" />;
}

export function MaximizeIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Maximize2 className={className} aria-hidden="true" />;
}

export function MinimizeIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Minimize2 className={className} aria-hidden="true" />;
}

export function RotateCcwIcon({ className = 'w-4 h-4' }: IconProps) {
  return <RotateCcw className={className} aria-hidden="true" />;
}

export function UndoIcon({ className = 'w-4 h-4' }: IconProps) {
  return <Undo2 className={className} aria-hidden="true" />;
}

export function GoogleIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12.24 10.285V14.4h6.806c-.275 1.765-2.056 5.174-6.806 5.174-4.095 0-7.439-3.389-7.439-7.574s3.345-7.574 7.439-7.574c2.33 0 3.891.989 4.785 1.849l3.254-3.138C18.189 1.186 15.479 0 12.24 0c-6.635 0-12 5.365-12 12s5.365 12 12 12c6.926 0 11.52-4.869 11.52-11.726 0-.788-.085-1.39-.189-1.989H12.24z" />
    </svg>
  );
}

export function GitHubIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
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
