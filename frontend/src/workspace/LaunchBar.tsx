import { NavLink } from "react-router";
import {
  Bot,
  Calendar,
  ChevronsLeft,
  ChevronsRight,
  CircleCheck,
  ListTodo,
  Settings,
} from "lucide-react";
import { BrandMark } from "../components/BrandMark";

const primaryItems = [
  { to: "/next", label: "Next", Icon: ListTodo },
  { to: "/calendar", label: "Calendar", Icon: Calendar },
  { to: "/done", label: "Done", Icon: CircleCheck },
  { to: "/agent", label: "Agent & MCP", Icon: Bot },
] as const;

interface LaunchBarProps {
  treeOpen: boolean;
  onToggleTree: () => void;
  wide?: boolean;
}

export function LaunchBar({ treeOpen, onToggleTree, wide }: LaunchBarProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className={`launch-bar${wide ? " wide" : ""}`}
    >
      <div className="launch-top">
        <NavLink
          to="/next"
          className="launch-brand"
          aria-label="TaskFlow home"
          title="TaskFlow"
        >
          <BrandMark size={28} />
        </NavLink>
        <div className="launch-div" aria-hidden="true" />
        {primaryItems.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            aria-label={label}
            title={label}
            className={({ isActive }) =>
              `launch-btn${isActive ? " active" : ""}`
            }
          >
            <Icon size={16} />
          </NavLink>
        ))}
      </div>
      <div className="launch-bot">
        <NavLink
          to="/workspace/settings"
          aria-label="Settings"
          title="Settings"
          className={({ isActive }) =>
            `launch-btn sm${isActive ? " active" : ""}`
          }
        >
          <Settings size={16} />
        </NavLink>
        <button
          type="button"
          className={`launch-btn sm${treeOpen ? "" : " ws-open"}`}
          aria-label={treeOpen ? "Collapse sidebar" : "Open sidebar"}
          title={treeOpen ? "Collapse sidebar ([)" : "Open sidebar ([)"}
          aria-expanded={treeOpen}
          onClick={onToggleTree}
        >
          {treeOpen ? <ChevronsLeft size={16} /> : <ChevronsRight size={16} />}
        </button>
      </div>
    </nav>
  );
}
