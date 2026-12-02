import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/archivo/wdth.css";
import "../styles/tokens.css";
import "../styles/shell.css";
import "./painel.css";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { applyPrefs, getPrefs } from "../lib/prefs";
import PainelApp from "./PainelApp";
import { PainelError } from "./PainelError";

applyPrefs(getPrefs());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary fallback={<PainelError />}>
      <PainelApp />
    </ErrorBoundary>
  </StrictMode>,
);
