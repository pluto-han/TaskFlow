import { createElement } from "react";
import {
  Bookmark,
  BookOpen,
  Briefcase,
  Bug,
  Calendar,
  Camera,
  Clock,
  Code2,
  Cpu,
  Database,
  FileText,
  Flag,
  FlaskConical,
  Folder,
  GitBranch,
  Globe,
  GraduationCap,
  Heart,
  House,
  Layers,
  LayoutGrid,
  Microscope,
  Music,
  PenLine,
  Plane,
  Rocket,
  Server,
  Shield,
  ShoppingBag,
  Star,
  Terminal,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export const FOLDER_COLORS = [
  { id: "", label: "Default" },
  { id: "#1B7A52", label: "Moss" },
  { id: "#0D9488", label: "Teal" },
  { id: "#0284C7", label: "Sky" },
  { id: "#2563EB", label: "Cobalt" },
  { id: "#6366F1", label: "Indigo" },
  { id: "#7C3AED", label: "Violet" },
  { id: "#DB2777", label: "Rose" },
  { id: "#DC2626", label: "Red" },
  { id: "#B84321", label: "Terracotta" },
  { id: "#B45309", label: "Ochre" },
  { id: "#CA8A04", label: "Amber" },
  { id: "#16A34A", label: "Green" },
  { id: "#475569", label: "Slate" },
  { id: "#64748B", label: "Steel" },
  { id: "#78716C", label: "Stone" },
] as const;

export const FOLDER_ICON_LIST: ReadonlyArray<{
  id: string;
  label: string;
  Icon: LucideIcon;
}> = [
  { id: "folder", label: "Folder", Icon: Folder },
  { id: "layers", label: "Layers", Icon: Layers },
  { id: "server", label: "Server", Icon: Server },
  { id: "layout-grid", label: "Grid", Icon: LayoutGrid },
  { id: "book-open", label: "Book", Icon: BookOpen },
  { id: "flask-conical", label: "Experiments", Icon: FlaskConical },
  { id: "pen-line", label: "Writing", Icon: PenLine },
  { id: "briefcase", label: "Work", Icon: Briefcase },
  { id: "house", label: "Home", Icon: House },
  { id: "code-2", label: "Code", Icon: Code2 },
  { id: "terminal", label: "Terminal", Icon: Terminal },
  { id: "database", label: "Database", Icon: Database },
  { id: "cpu", label: "Compute", Icon: Cpu },
  { id: "globe", label: "Web", Icon: Globe },
  { id: "git-branch", label: "Branch", Icon: GitBranch },
  { id: "bug", label: "Bugs", Icon: Bug },
  { id: "rocket", label: "Launch", Icon: Rocket },
  { id: "shield", label: "Security", Icon: Shield },
  { id: "wrench", label: "Tools", Icon: Wrench },
  { id: "file-text", label: "Docs", Icon: FileText },
  { id: "graduation-cap", label: "Academic", Icon: GraduationCap },
  { id: "microscope", label: "Research", Icon: Microscope },
  { id: "calendar", label: "Schedule", Icon: Calendar },
  { id: "clock", label: "Time", Icon: Clock },
  { id: "heart", label: "Health", Icon: Heart },
  { id: "shopping-bag", label: "Errands", Icon: ShoppingBag },
  { id: "plane", label: "Travel", Icon: Plane },
  { id: "music", label: "Music", Icon: Music },
  { id: "camera", label: "Media", Icon: Camera },
  { id: "star", label: "Starred", Icon: Star },
  { id: "bookmark", label: "Reading", Icon: Bookmark },
  { id: "flag", label: "Milestone", Icon: Flag },
];

const iconMap = new Map<string, LucideIcon>(
  FOLDER_ICON_LIST.map((entry) => [entry.id, entry.Icon]),
);

export function resolveFolderIcon(name?: string): LucideIcon {
  if (!name) return Folder;
  return iconMap.get(name) ?? Folder;
}

export function FolderIcon({
  name,
  size = 15,
}: {
  name?: string;
  size?: number;
}) {
  return createElement(resolveFolderIcon(name), { size });
}
