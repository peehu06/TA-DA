import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router";
import {
  Bell,
  CalendarRange,
  ChartNoAxesCombined,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Flower2,
  GraduationCap,
  Heart,
  House,
  Image,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Telescope,
  Timer,
  X,
} from "lucide-react";
import emblem from "./assets/tada-emblem.svg";
import { CelestialBackground } from "./components/CelestialBackground";
import { StartupScreen } from "./components/StartupScreen";
import { Sticker } from "./components/Sticker";
import {
  AppearanceRuntime,
  usePreferenceImage,
} from "./features/settings/AppearanceRuntime";
import { EmptyState } from "./components/State";
import { ChunkErrorBoundary } from "./components/ChunkErrorBoundary";
import {
  ActivityIndicator,
  ActivityRuntime,
} from "./features/activity/ActivityRuntime";
import { FocusRuntime } from "./features/focus/FocusRuntime";
import { useFocus } from "./features/focus/focus-store";
import { MeditationRuntime } from "./features/meditation/MeditationRuntime";
import { useMeditation } from "./features/meditation/meditation-store";
import { ReminderRuntime } from "./features/reminders/ReminderRuntime";
import {
  canOpenLittleGenie,
  isAllowedLittleGeniePrompt,
  LittleGenieIntentContext,
  type LittleGeniePrompt,
} from "./features/starmind/GenieIntent";
const TaskDialog = lazy(() =>
  import("./features/tasks/TaskDialog").then(({ TaskDialog }) => ({
    default: TaskDialog,
  })),
);
const Dashboard = lazy(() =>
  import("./pages/Dashboard").then(({ Dashboard }) => ({ default: Dashboard })),
);
const Settings = lazy(() =>
  import("./pages/Settings").then(({ Settings }) => ({ default: Settings })),
);
const About = lazy(() =>
  import("./pages/About").then(({ About }) => ({ default: About })),
);
const PrivacyNotes = lazy(() =>
  import("./pages/About").then(({ PrivacyNotes }) => ({
    default: PrivacyNotes,
  })),
);
const ReminderCenter = lazy(() =>
  import("./pages/ReminderCenter").then(({ ReminderCenter }) => ({
    default: ReminderCenter,
  })),
);
const StarGarden = lazy(() =>
  import("./pages/StarGarden").then(({ StarGarden }) => ({
    default: StarGarden,
  })),
);
import { useLearning } from "./features/learning/learning-store";
const Tasks = lazy(() =>
  import("./pages/Tasks").then(({ Tasks }) => ({ default: Tasks })),
);
import type { Task } from "./services/storage";
import { useUniverse } from "./stores/universe";
import { webWorkspace } from "./services/web-workspace";
import "./styles/activity.css";
import "./styles/studio.css";
import "./styles/stage7b.css";
import "./styles/stage8b.css";
import "./styles/stage8c.css";
import "./styles/stage8d.css";
import "./styles/stage8e.css";
import "./styles/stage8f.css";
import { useDesktopWindow } from "./features/settings/desktop-window";
import { StardustCursor } from "./features/effects/StardustCursor";
import {
  cursorPreferences,
  needsWelcomeGuide,
} from "./features/settings/studio";
import { WelcomeGuide } from "./features/settings/WelcomeGuide";
import { MobileNavigation } from "./components/MobileNavigation";
import {
  PwaUpdateNotice,
  WorkspaceConnectionNotice,
} from "./features/workspace/PortableWorkspace";
import { WorkspaceModeNotice } from "./features/workspace/WorkspaceModeNotice";
import {
  initializeWorkspaceMode,
  useWorkspaceMode,
} from "./features/workspace/workspace-mode";
import "./styles/workspace-mode.css";

const WorkspaceRefresh = lazy(() =>
  import("./features/workspace/WorkspaceRefresh").then(
    ({ WorkspaceRefresh }) => ({ default: WorkspaceRefresh }),
  ),
);

const StudyGalaxy = lazy(() =>
  import("./pages/StudyGalaxy").then(({ StudyGalaxy }) => ({
    default: StudyGalaxy,
  })),
);
const SkillConstellation = lazy(() =>
  import("./pages/SkillConstellation").then(({ SkillConstellation }) => ({
    default: SkillConstellation,
  })),
);
const MoonlightMeditation = lazy(() =>
  import("./pages/MoonlightMeditation").then(({ MoonlightMeditation }) => ({
    default: MoonlightMeditation,
  })),
);
const LittleStar = lazy(() =>
  import("./pages/LittleStar").then(({ LittleStar }) => ({
    default: LittleStar,
  })),
);
const Dreamscape = lazy(() =>
  import("./pages/Dreamscape").then(({ Dreamscape }) => ({
    default: Dreamscape,
  })),
);
const TinyRituals = lazy(() =>
  import("./pages/TinyRituals").then(({ TinyRituals }) => ({
    default: TinyRituals,
  })),
);
const MonthlyPlanner = lazy(() =>
  import("./pages/MonthlyPlanner").then(({ MonthlyPlanner }) => ({
    default: MonthlyPlanner,
  })),
);
const MyJourney = lazy(() =>
  import("./pages/MyJourney").then(({ MyJourney }) => ({ default: MyJourney })),
);
const PCActivity = lazy(() =>
  import("./pages/PCActivity").then(({ PCActivity }) => ({
    default: PCActivity,
  })),
);
const StarMind = lazy(() =>
  import("./pages/StarMind").then(({ StarMind }) => ({ default: StarMind })),
);
const GenieLauncher = lazy(() =>
  import("./features/starmind/GenieLauncher").then(({ GenieLauncher }) => ({
    default: GenieLauncher,
  })),
);

const loadingLearning = (
  <p className="surface loading" role="status">
    Opening your learning workspace…
  </p>
);

const navigation = [
  {
    heading: "Workspace",
    items: [
      { to: "/", name: "My Universe", icon: House },
      { to: "/tasks", name: "TA-DA Tasks", icon: ClipboardList },
      { to: "/reminders", name: "Reminder Center", icon: Bell },
      { to: "/meditation", name: "Moonlight Meditation", icon: Moon },
      { to: "/dreamscape", name: "Dreamscape", icon: Image },
    ],
  },
  {
    heading: "Growth",
    items: [
      { to: "/study", name: "Study Galaxy", icon: GraduationCap },
      { to: "/skills", name: "Skill Constellation", icon: Telescope },
      { to: "/starmind", name: "Little Genie", icon: Sparkles },
      { to: "/comfort", name: "Little Star", icon: Heart },
      { to: "/focus", name: "Star Garden", icon: Timer },
      { to: "/habits", name: "Tiny Rituals", icon: Flower2 },
      { to: "/plan", name: "My 30-Day Plan", icon: CalendarRange },
    ],
  },
  {
    heading: "Insights",
    items: [
      { to: "/journey", name: "My Journey", icon: ChartNoAxesCombined },
      { to: "/activity", name: "PC Activity", icon: Monitor },
      { to: "/settings", name: "Settings", icon: Settings2 },
    ],
  },
];

export function App() {
  const { preferences, load, loadError } = useUniverse();
  const workspaceMode = useWorkspaceMode((state) => state.mode);
  const workspaceInitialized = useWorkspaceMode((state) => state.initialized);
  const workspaceInitializationError = useWorkspaceMode(
    (state) => state.initializationError,
  );
  const desktopConnected = !webWorkspace && workspaceMode === "connected";
  const avatar = usePreferenceImage(preferences?.avatarId);
  const [today, setToday] = useState(() => new Date());
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileNavigationTrigger = useRef<HTMLButtonElement | null>(null);
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<{ task: Task | null } | null>(null);
  const [genieRequest, setGenieRequest] = useState<LittleGeniePrompt | null>(
    null,
  );
  const location = useLocation();
  const focusActive = useFocus((state) =>
    Boolean(state.snapshot?.timer.timerId),
  );
  const meditationActive = useMeditation((state) =>
    Boolean(state.snapshot?.active),
  );
  const immersive =
    ["/focus", "/meditation"].includes(location.pathname) &&
    new URLSearchParams(location.search).get("immersive") === "1";
  const compact = useDesktopWindow((state) => state.snapshot?.compact === true);
  const desktopChange = useDesktopWindow((state) => state.change);
  const navigate = useNavigate();
  const protectedMode =
    immersive ||
    compact ||
    mobileOpen ||
    focusActive ||
    meditationActive ||
    editor !== null;
  const genieRequestsAllowed = canOpenLittleGenie(
    location.pathname,
    webWorkspace,
    protectedMode,
  );
  const prepareGenie = useCallback(
    (input: Omit<LittleGeniePrompt, "id">) => {
      if (!genieRequestsAllowed || !isAllowedLittleGeniePrompt(input))
        return false;
      const id =
        globalThis.crypto?.randomUUID?.() ??
        `genie-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setGenieRequest({ ...input, id });
      return true;
    },
    [genieRequestsAllowed],
  );
  const handleGenieRequestHandled = useCallback((id: string) => {
    setGenieRequest((current) => (current?.id === id ? null : current));
  }, []);
  const genieIntent = useMemo(
    () => ({ available: genieRequestsAllowed, prepare: prepareGenie }),
    [genieRequestsAllowed, prepareGenie],
  );
  const withGenieIntent = (page: ReactNode) => (
    <LittleGenieIntentContext.Provider value={genieIntent}>
      {page}
    </LittleGenieIntentContext.Provider>
  );
  useEffect(() => {
    if (compact && location.pathname !== "/focus")
      void desktopChange({ type: "compact", enabled: false });
  }, [compact, desktopChange, location.pathname]);
  const group = navigation.find(({ items }) =>
    items.some(({ to }) => to === location.pathname),
  );
  const page = group?.items.find(({ to }) => to === location.pathname);
  const mobilePageTitle =
    page?.name ??
    (location.pathname === "/about"
      ? "About TA-DA"
      : location.pathname === "/privacy"
        ? "Privacy notes"
        : "Page unavailable");
  const startTask = () => setEditor({ task: null });
  const editTask = (task: Task) => setEditor({ task });
  useEffect(() => {
    let active = true;
    void initializeWorkspaceMode().finally(() => {
      if (!active) return;
      void load();
      void useLearning.getState().refresh();
    });
    return () => {
      active = false;
    };
  }, [load]);
  useEffect(() => {
    const clock = window.setInterval(() => setToday(new Date()), 30_000);
    const update = () => setToday(new Date());
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(clock);
      window.removeEventListener("focus", update);
    };
  }, []);
  useEffect(() => {
    const desktop = window.matchMedia?.("(min-width: 901px)");
    const reset = () => {
      if (desktop?.matches) setMobileOpen(false);
    };
    desktop?.addEventListener("change", reset);
    return () => desktop?.removeEventListener("change", reset);
  }, []);
  useEffect(() => {
    const title =
      location.pathname === "/about"
        ? "About"
        : location.pathname === "/privacy"
          ? "Privacy notes"
          : "Page unavailable";
    document.title = `${page?.name ?? title} · TA-DA`;
  }, [page, location.pathname]);

  function searchTasks(event: FormEvent) {
    event.preventDefault();
    const query = search.trim();
    navigate(query ? `/tasks?${new URLSearchParams({ q: query })}` : "/tasks");
    setSearch("");
  }

  if (!preferences || !workspaceInitialized || workspaceInitializationError)
    return (
      <StartupScreen
        error={workspaceInitializationError ?? loadError}
        retry={() => {
          void initializeWorkspaceMode().then(() => load());
        }}
      />
    );

  const connectedRouteAvailable = [
    "/tasks",
    "/study",
    "/skills",
    "/focus",
    "/meditation",
    "/reminders",
    "/dreamscape",
    "/habits",
    "/plan",
    "/settings",
    "/about",
    "/privacy",
    "/activity",
  ].includes(location.pathname);
  const connectedPageUnavailable = desktopConnected && !connectedRouteAvailable;

  function closeNavigation(destination: "menu" | "main") {
    if (!mobileOpen) return;
    setMobileOpen(false);
    const returnTarget =
      destination === "menu"
        ? (mobileNavigationTrigger.current ??
          document.getElementById("mobile-menu"))
        : document.getElementById("main-content");
    requestAnimationFrame(() => returnTarget?.focus());
  }

  function openMobileNavigation(trigger: HTMLButtonElement) {
    mobileNavigationTrigger.current = trigger;
    setMobileOpen(true);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(".mobile-close")?.focus(),
    );
  }

  return (
    <div
      className={`app-shell ${collapsed ? "sidebar-collapsed" : ""} ${mobileOpen ? "mobile-open" : ""} ${compact && location.pathname === "/focus" ? "compact-focus" : ""} ${immersive ? "sanctuary-mode" : ""}`}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
    >
      <CelestialBackground
        quiet={
          location.pathname === "/meditation" ||
          location.pathname === "/comfort" ||
          compact ||
          immersive
        }
      />
      <AppearanceRuntime />
      {preferences && (
        <StardustCursor
          preferences={cursorPreferences(preferences.studio?.effects.cursor)}
          disabled={
            preferences.reducedMotion ||
            immersive ||
            preferences.studio?.contrast ||
            preferences.studio?.effects.intensity === "off" ||
            location.pathname === "/meditation" ||
            (compact && location.pathname === "/focus")
          }
          focusPage={location.pathname === "/focus"}
          checkExercise={location.pathname === "/comfort"}
        />
      )}
      <FocusRuntime />
      <MeditationRuntime />
      {!desktopConnected && <ReminderRuntime />}
      <ActivityRuntime />
      {(webWorkspace || desktopConnected) && (
        <Suspense fallback={null}>
          <WorkspaceRefresh />
        </Suspense>
      )}
      <a
        className="skip-link"
        tabIndex={mobileOpen ? -1 : undefined}
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        Skip to content
      </a>
      {mobileOpen && (
        <button
          className="mobile-scrim"
          type="button"
          aria-label="Close navigation"
          tabIndex={-1}
          onClick={() => closeNavigation("menu")}
        />
      )}
      <aside
        className="sidebar"
        id="sidebar"
        aria-label="Application sidebar"
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen || undefined}
        onKeyDown={(event) => {
          if (!mobileOpen) return;
          if (event.key === "Escape") {
            event.preventDefault();
            closeNavigation("menu");
          } else if (event.key === "Tab") {
            const controls = [
              ...event.currentTarget.querySelectorAll<HTMLElement>(
                "a[href],button:not(:disabled)",
              ),
            ].filter((element) => element.getClientRects().length > 0);
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (
              (event.shiftKey && event.target === first) ||
              (!event.shiftKey && event.target === last)
            ) {
              event.preventDefault();
              (event.shiftKey ? last : first)?.focus();
            }
          }
        }}
      >
        <div className="brand-row">
          <Link
            to="/"
            className="brand"
            aria-label="TA-DA home"
            onClick={() => closeNavigation("main")}
          >
            <span className="brand-mark" aria-hidden="true">
              <img src={emblem} alt="" width={42} height={42} />
            </span>
            <span className="brand-word">
              TA<span>–</span>DA
            </span>
          </Link>
          <button
            className="icon-button desktop-collapse"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="main-nav"
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? (
              <PanelLeftOpen size={17} />
            ) : (
              <PanelLeftClose size={17} />
            )}
          </button>
          <button
            className="icon-button mobile-close"
            aria-label="Close navigation"
            onClick={() => closeNavigation("menu")}
          >
            <X size={18} />
          </button>
        </div>
        <nav className="nav" id="main-nav" aria-label="Main navigation">
          {navigation.map(({ heading, items }) => (
            <div
              className="nav-group"
              key={heading}
              data-section={heading.toLowerCase()}
            >
              <p>{heading}</p>
              {items.map(({ to, name, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === "/"}
                  aria-label={name}
                  title={name}
                  onClick={() => closeNavigation("main")}
                >
                  <Icon size={17} strokeWidth={1.65} />
                  <span>{name}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <Link
          to="/settings"
          className="sidebar-footer"
          aria-label="Profile settings"
          onClick={() => closeNavigation("main")}
        >
          <span
            className="avatar"
            style={
              preferences?.studio
                ? { backgroundColor: preferences.studio.profileColor }
                : undefined
            }
          >
            {avatar ? (
              <img src={avatar} alt="" />
            ) : (
              <Sticker name="sleepy-moon" size={27} />
            )}
          </span>
          <span>
            <strong>{preferences?.displayName || "Little star"}</strong>
            <small>Profile settings</small>
          </span>
          <Settings2 className="footer-icon" size={16} />
        </Link>
      </aside>
      <div className="workspace" inert={mobileOpen}>
        <PwaUpdateNotice />
        <WorkspaceConnectionNotice />
        {!webWorkspace && <WorkspaceModeNotice />}
        <header className="topbar">
          <MobileNavigation
            pageTitle={mobilePageTitle}
            menuOpen={mobileOpen}
            quickAddDisabled={Boolean(loadError)}
            onQuickAdd={startTask}
            onOpenMore={openMobileNavigation}
          />
          <div className="breadcrumb">
            {page && group && (
              <nav className="page-crumb" aria-label="Breadcrumb">
                <span className="crumb-group">{group.heading}</span>
                <ChevronRight size={13} aria-hidden="true" />
                <span aria-current="page">{page.name}</span>
              </nav>
            )}
          </div>
          <div className="top-actions">
            <ActivityIndicator />
            <form
              className="search-field global-search"
              role="search"
              onSubmit={searchTasks}
            >
              <button
                className="icon-button"
                type="submit"
                aria-label="Search tasks"
              >
                <Search size={16} />
              </button>
              <input
                aria-label="Search all tasks"
                placeholder="Search tasks…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </form>
            <button
              className="button secondary quick-add"
              data-dialog-return
              aria-label="Quick add"
              onClick={startTask}
              disabled={!preferences || Boolean(loadError)}
            >
              <Plus size={17} /> <span>Quick add</span>
            </button>
          </div>
        </header>
        <main id="main-content" className="main-content" tabIndex={-1}>
          <div className="page" key={location.pathname}>
            <ChunkErrorBoundary key={location.pathname}>
              <Suspense
                fallback={
                  <p className="surface loading" role="status">
                    Opening your workspace…
                  </p>
                }
              >
                {connectedPageUnavailable ? (
                  <section className="surface connected-page-unavailable">
                    <h2>This page is not connected in the Windows app yet</h2>
                    <p>
                      Connected Workspace supports tasks and ordinary academic
                      records. Other pages remain in My Local Universe and were
                      not copied or merged.
                    </p>
                    <div className="studio-nav">
                      <Link className="button secondary" to="/tasks">
                        Open connected tasks
                      </Link>
                      <Link
                        className="button secondary"
                        to="/settings?section=workspace"
                      >
                        Workspace settings
                      </Link>
                    </div>
                  </section>
                ) : (
                  <Routes>
                    <Route
                      index
                      element={<Dashboard today={today} add={startTask} />}
                    />
                    <Route
                      path="/tasks"
                      element={withGenieIntent(
                        <Tasks today={today} add={startTask} edit={editTask} />,
                      )}
                    />
                    <Route path="/settings" element={<Settings />} />
                    <Route path="/about" element={<About />} />
                    <Route path="/privacy" element={<PrivacyNotes />} />
                    <Route path="/reminders" element={<ReminderCenter />} />
                    <Route path="/focus" element={<StarGarden />} />
                    <Route
                      path="/starmind"
                      element={
                        webWorkspace ? (
                          <Suspense
                            fallback={
                              <p className="surface loading" role="status">
                                Opening StarMind…
                              </p>
                            }
                          >
                            <StarMind />
                          </Suspense>
                        ) : (
                          <section className="surface loading">
                            <h2>
                              Little Genie is available in the shared web
                              workspace
                            </h2>
                            <p>
                              This desktop build does not send requests to
                              Gemini. Open the shared TA-DA PWA to use the
                              optional, Free-tier assistant.
                            </p>
                          </section>
                        )
                      }
                    />
                    <Route
                      path="/journey"
                      element={
                        <Suspense
                          fallback={
                            <p className="surface loading" role="status">
                              Opening My Journey…
                            </p>
                          }
                        >
                          <MyJourney />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/plan"
                      element={
                        <Suspense
                          fallback={
                            <p className="surface loading" role="status">
                              Opening your plans…
                            </p>
                          }
                        >
                          {withGenieIntent(<MonthlyPlanner />)}
                        </Suspense>
                      }
                    />
                    <Route
                      path="/habits"
                      element={
                        <Suspense
                          fallback={
                            <p className="surface loading" role="status">
                              Opening Tiny Rituals…
                            </p>
                          }
                        >
                          {withGenieIntent(<TinyRituals />)}
                        </Suspense>
                      }
                    />
                    <Route
                      path="/dreamscape"
                      element={
                        <Suspense
                          fallback={
                            <p className="surface loading" role="status">
                              Opening Dreamscape…
                            </p>
                          }
                        >
                          {withGenieIntent(<Dreamscape />)}
                        </Suspense>
                      }
                    />
                    <Route
                      path="/comfort"
                      element={
                        <Suspense
                          fallback={
                            <p className="surface loading" role="status">
                              Opening Little Star…
                            </p>
                          }
                        >
                          <LittleStar />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/meditation"
                      element={
                        <Suspense
                          fallback={
                            <p className="surface loading" role="status">
                              Opening Moonlight Meditation…
                            </p>
                          }
                        >
                          <MoonlightMeditation today={today} />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/study"
                      element={
                        <Suspense fallback={loadingLearning}>
                          {withGenieIntent(<StudyGalaxy today={today} />)}
                        </Suspense>
                      }
                    />
                    <Route
                      path="/skills"
                      element={
                        <Suspense fallback={loadingLearning}>
                          {withGenieIntent(
                            <SkillConstellation today={today} />,
                          )}
                        </Suspense>
                      }
                    />
                    <Route
                      path="/activity"
                      element={
                        <Suspense
                          fallback={
                            <p className="surface loading" role="status">
                              Opening PC Activity…
                            </p>
                          }
                        >
                          <PCActivity />
                        </Suspense>
                      }
                    />
                    <Route
                      path="*"
                      element={
                        <section className="surface">
                          <EmptyState
                            title="Page unavailable"
                            action={
                              <Link className="button secondary" to="/">
                                <CircleHelp size={17} /> Back to My Universe
                              </Link>
                            }
                          >
                            Choose a page from the navigation to continue.
                          </EmptyState>
                        </section>
                      }
                    />
                  </Routes>
                )}
              </Suspense>
            </ChunkErrorBoundary>
          </div>
        </main>
      </div>
      {webWorkspace && (
        <Suspense fallback={null}>
          <GenieLauncher
            visible={Boolean(
              preferences && preferences.studio?.genieLauncherVisible !== false,
            )}
            request={genieRequest}
            onRequestHandled={handleGenieRequestHandled}
            requestsAllowed={genieRequestsAllowed}
            suppressed={
              immersive ||
              compact ||
              mobileOpen ||
              focusActive ||
              meditationActive ||
              editor !== null ||
              ["/focus", "/meditation", "/dreamscape", "/starmind"].includes(
                location.pathname,
              )
            }
          />
        </Suspense>
      )}
      {editor && (
        <ChunkErrorBoundary key={editor.task?.id ?? "new-task-dialog"}>
          <Suspense fallback={null}>
            <TaskDialog task={editor.task} onClose={() => setEditor(null)} />
          </Suspense>
        </ChunkErrorBoundary>
      )}
      {needsWelcomeGuide(preferences.studio) && (
        <WelcomeGuide onClose={() => undefined} />
      )}
    </div>
  );
}
