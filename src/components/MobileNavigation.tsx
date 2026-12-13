import {
  Bell,
  CalendarRange,
  ClipboardList,
  House,
  Menu,
  Plus,
  Timer,
} from "lucide-react";
import { Link, NavLink, useLocation } from "react-router";
import emblem from "../assets/tada-emblem.svg";

const primaryPaths = ["/", "/tasks", "/focus", "/plan"];

type MobileNavigationProps = {
  pageTitle: string;
  menuOpen: boolean;
  quickAddDisabled: boolean;
  onQuickAdd: () => void;
  onOpenMore: (trigger: HTMLButtonElement) => void;
};

export function MobileNavigation({
  pageTitle,
  menuOpen,
  quickAddDisabled,
  onQuickAdd,
  onOpenMore,
}: MobileNavigationProps) {
  const location = useLocation();
  const moreIsCurrent = !primaryPaths.includes(location.pathname);

  return (
    <>
      <div className="mobile-app-header">
        <Link to="/" className="mobile-brand" aria-label="TA-DA home">
          <img src={emblem} width={30} height={30} alt="" />
          <span>
            TA<span>–</span>DA
          </span>
        </Link>
        <span className="mobile-page-title" aria-hidden="true">
          {pageTitle}
        </span>
        <div className="mobile-header-actions">
          <button
            className="icon-button mobile-header-control"
            type="button"
            aria-label="Quick add task"
            title="Quick add task"
            data-dialog-return
            onClick={onQuickAdd}
            disabled={quickAddDisabled}
          >
            <Plus size={20} />
          </button>
          <NavLink
            to="/reminders"
            className="icon-button mobile-header-control"
            aria-label="Reminder Center"
            title="Reminder Center"
          >
            <Bell size={19} />
          </NavLink>
          <button
            id="mobile-menu"
            className="icon-button mobile-header-control"
            type="button"
            aria-label="Open more navigation"
            aria-haspopup="dialog"
            aria-controls="sidebar"
            aria-expanded={menuOpen}
            onClick={(event) => onOpenMore(event.currentTarget)}
          >
            <Menu size={20} />
          </button>
        </div>
      </div>
      <nav className="mobile-bottom-nav" aria-label="Mobile primary navigation">
        <NavLink to="/" end aria-label="Home">
          <House size={19} />
          <span>Home</span>
        </NavLink>
        <NavLink to="/tasks" aria-label="Tasks">
          <ClipboardList size={19} />
          <span>Tasks</span>
        </NavLink>
        <NavLink to="/focus" aria-label="Focus">
          <Timer size={19} />
          <span>Focus</span>
        </NavLink>
        <NavLink to="/plan" aria-label="Planner">
          <CalendarRange size={19} />
          <span>Planner</span>
        </NavLink>
        <button
          className="mobile-more"
          type="button"
          aria-label="More"
          aria-current={moreIsCurrent ? "page" : undefined}
          aria-haspopup="dialog"
          aria-controls="sidebar"
          aria-expanded={menuOpen}
          onClick={(event) => onOpenMore(event.currentTarget)}
        >
          <Menu size={19} />
          <span>More</span>
        </button>
      </nav>
    </>
  );
}
