import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fraunces";
import { App } from "./App";
import { WorkspaceGate } from "./components/WorkspaceGate";
import { webWorkspace } from "./services/web-workspace";
import { startPwaRuntime } from "./features/workspace/pwa-runtime";
import "./styles/theme.css";
import "./styles/identity.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HashRouter>
      {webWorkspace ? (
        <WorkspaceGate>
          <App />
        </WorkspaceGate>
      ) : (
        <App />
      )}
    </HashRouter>
  </StrictMode>,
);
startPwaRuntime();
