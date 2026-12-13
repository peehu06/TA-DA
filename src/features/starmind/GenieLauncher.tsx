import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Minimize2, X } from "lucide-react";
import { useLocation } from "react-router";
import { GenieMascot } from "./GenieMascot";
import type { LittleGeniePrompt } from "./GenieIntent";
import "../../styles/genie-launcher.css";

const StarMind = lazy(() =>
  import("../../pages/StarMind").then(({ StarMind }) => ({
    default: StarMind,
  })),
);

type GenieLauncherProps = {
  visible: boolean;
  suppressed: boolean;
  requestsAllowed: boolean;
  request: LittleGeniePrompt | null;
  onRequestHandled: (id: string) => void;
};

export function GenieLauncher({
  visible,
  suppressed,
  requestsAllowed,
  request,
  onRequestHandled,
}: GenieLauncherProps) {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [preparedRequest, setPreparedRequest] =
    useState<LittleGeniePrompt | null>(null);
  const routeRef = useRef(`${location.pathname}${location.search}`);

  useEffect(() => {
    if (!requestsAllowed) {
      if (dialogRef.current?.open) dialogRef.current.close();
      setOpen(false);
      setEverOpened(false);
      setPreparedRequest(null);
      return;
    }
    const dialog = dialogRef.current;
    if (!dialog || !everOpened) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [everOpened, open, requestsAllowed]);

  useEffect(() => {
    if (!request) return;
    if (!requestsAllowed) {
      onRequestHandled(request.id);
      return;
    }
    openerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setPreparedRequest(request);
    setEverOpened(true);
    setOpen(true);
    onRequestHandled(request.id);
  }, [request, requestsAllowed, onRequestHandled]);

  useEffect(() => {
    const route = `${location.pathname}${location.search}`;
    if (routeRef.current !== route && open) minimize();
    routeRef.current = route;
  }, [location.pathname, location.search, open]);

  function launch() {
    openerRef.current = launcherRef.current;
    setEverOpened(true);
    setOpen(true);
  }

  function minimize() {
    if (dialogRef.current?.open) dialogRef.current.close();
    setOpen(false);
  }

  function close() {
    if (dialogRef.current?.open) dialogRef.current.close();
    setOpen(false);
    setEverOpened(false);
    setPreparedRequest(null);
    requestAnimationFrame(() => {
      const fallback = visible && !suppressed ? launcherRef.current : null;
      const opener = openerRef.current;
      (fallback ?? (opener?.isConnected ? opener : null))?.focus();
    });
  }

  const showLauncher = visible && !suppressed;
  if (!showLauncher && !everOpened) return null;

  return (
    <>
      {showLauncher && (
        <button
          ref={launcherRef}
          className="genie-launcher"
          type="button"
          onClick={launch}
          aria-label="Open Little Genie assistant"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={everOpened ? "little-genie-dialog" : undefined}
        >
          <GenieMascot />
          <span>Ask Genie</span>
        </button>
      )}
      {everOpened && (
        <dialog
          ref={dialogRef}
          className="genie-dialog"
          id="little-genie-dialog"
          aria-labelledby="genie-title"
          aria-modal="true"
          onCancel={(event) => {
            event.preventDefault();
            minimize();
          }}
          onClose={() => setOpen(false)}
          onClick={(event) => {
            if (event.target === event.currentTarget) minimize();
          }}
        >
          <header className="genie-dialog-bar">
            <span className="genie-dialog-brand">
              <GenieMascot />
              Little Genie
            </span>
            <div className="genie-dialog-actions">
              <button
                className="icon-button"
                type="button"
                aria-label="Minimize Little Genie"
                onClick={minimize}
              >
                <Minimize2 size={17} aria-hidden="true" />
              </button>
              <button
                className="icon-button"
                type="button"
                aria-label="Close Little Genie and clear this chat"
                onClick={close}
              >
                <X size={17} aria-hidden="true" />
              </button>
            </div>
          </header>
          <Suspense
            fallback={
              <p className="genie-panel-loading" role="status">
                Opening Little Genie…
              </p>
            }
          >
            <StarMind
              presentation="panel"
              isOpen={open}
              preparedRequest={preparedRequest}
            />
          </Suspense>
        </dialog>
      )}
    </>
  );
}
