import { create } from "zustand";
import { useFocus } from "../focus/focus-store";
import { useMeditation } from "../meditation/meditation-store";
import { webWorkspace } from "../../services/web-workspace";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface PwaState {
  supported: boolean | null;
  installed: boolean;
  installPrompt: BeforeInstallPromptEvent | null;
  registration: ServiceWorkerRegistration | null;
  updateAvailable: boolean;
  updateApplying: boolean;
  updatePromptDismissed: boolean;
  updateMessage: string;
  installMessage: string;
  set: (state: Partial<PwaState>) => void;
}

export const usePwa = create<PwaState>((set) => ({
  supported: null,
  installed: false,
  installPrompt: null,
  registration: null,
  updateAvailable: false,
  updateApplying: false,
  updatePromptDismissed: false,
  updateMessage: "",
  installMessage: "",
  set: (state) => set(state),
}));

let started = false;

function isInstalled() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function startPwaRuntime() {
  if (started) return;
  started = true;
  if (!webWorkspace || !import.meta.env.PROD) return;
  const store = usePwa.getState();
  store.set({ installed: isInstalled() });
  if (!("serviceWorker" in navigator)) {
    store.set({ supported: false });
    return;
  }
  store.set({ supported: true });

  const refreshInstalled = () =>
    usePwa.getState().set({ installed: isInstalled() });
  const appInstalled = () =>
    usePwa.getState().set({
      installed: true,
      installPrompt: null,
      installMessage: "TA-DA is installed on this device.",
    });
  const installPrompt = (event: Event) => {
    event.preventDefault();
    usePwa.getState().set({ installPrompt: event as BeforeInstallPromptEvent });
  };
  const controllerChanged = () => {
    if (!usePwa.getState().updateApplying) return;
    usePwa.getState().set({ updateApplying: false });
    window.location.reload();
  };
  window.addEventListener("beforeinstallprompt", installPrompt);
  window.addEventListener("appinstalled", appInstalled);
  window
    .matchMedia("(display-mode: standalone)")
    .addEventListener?.("change", refreshInstalled);
  navigator.serviceWorker.addEventListener(
    "controllerchange",
    controllerChanged,
  );

  void navigator.serviceWorker
    .register("./sw.js")
    .then((registration) => {
      usePwa.getState().set({ registration });
      const detectWaiting = () => {
        if (registration.waiting && navigator.serviceWorker.controller) {
          usePwa.getState().set({
            updateAvailable: true,
            updatePromptDismissed: false,
          });
        }
      };
      detectWaiting();
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed") detectWaiting();
        });
      });
    })
    .catch(() => {
      usePwa.getState().set({ supported: false });
    });
}

export async function installPwa() {
  const prompt = usePwa.getState().installPrompt;
  if (!prompt) return;
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    usePwa.getState().set({
      installPrompt: null,
      installMessage:
        choice.outcome === "accepted"
          ? "Installation started. Your browser will finish adding TA-DA."
          : "Installation was dismissed. You can use your browser’s app menu later.",
    });
  } catch {
    usePwa.getState().set({
      installMessage: "Your browser could not open its install prompt.",
    });
  }
}

export function dismissPwaUpdate() {
  usePwa.getState().set({ updatePromptDismissed: true, updateMessage: "" });
}

export async function applyPwaUpdate() {
  const state = usePwa.getState();
  if (!state.registration?.waiting) return;
  const focusActive =
    useFocus.getState().snapshot?.timer.timerId !== null &&
    useFocus.getState().snapshot?.timer.timerId !== undefined;
  const meditationActive = Boolean(useMeditation.getState().snapshot?.active);
  const openDialog = document.querySelector(
    '[role="dialog"], [aria-modal="true"]',
  );
  if (focusActive || meditationActive || openDialog) {
    usePwa.getState().set({
      updateMessage:
        focusActive || meditationActive
          ? "Finish your active focus or meditation session before applying the update."
          : "Close the open dialog and save any changes before applying the update.",
    });
    return;
  }
  if (
    !window.confirm(
      "Apply the TA-DA update and reload this app? Save any unsaved changes first.",
    )
  )
    return;
  usePwa
    .getState()
    .set({ updateApplying: true, updateMessage: "Applying update…" });
  try {
    state.registration.waiting.postMessage({ type: "TA-DA_APPLY_UPDATE" });
  } catch {
    usePwa.getState().set({
      updateApplying: false,
      updateMessage: "The update could not be applied. Try again later.",
    });
  }
}

export function installGuidance(userAgent: string) {
  if (/iPhone|iPad|iPod/i.test(userAgent))
    return "On iPhone or iPad, open this HTTPS address in Safari, tap Share → Add to Home Screen, then enable Open as Web App if shown.";
  if (/Android/i.test(userAgent))
    return "On Android, open this HTTPS address in Chrome or another supported browser. Use its menu to choose Install app; if that option is unavailable, choose Add to Home screen.";
  if (/Edg\//i.test(userAgent))
    return "In Microsoft Edge, open Settings and more → More tools → Apps → Install this site as an app.";
  if (/Chrome\//i.test(userAgent))
    return "In a desktop Chromium browser, use the install icon in the address bar or the browser’s Install app menu.";
  return "Use your browser’s Install app or Add to Home Screen option. Availability depends on the browser and device.";
}
