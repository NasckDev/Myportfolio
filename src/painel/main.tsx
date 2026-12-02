import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/archivo/wdth.css";
import "../styles/tokens.css";
import "../styles/shell.css";
import "./painel.css";
import { applyPrefs, getPrefs } from "../lib/prefs";
import PainelApp from "./PainelApp";

applyPrefs(getPrefs());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PainelApp />
  </StrictMode>,
);
