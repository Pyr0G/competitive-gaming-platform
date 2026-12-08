import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./app/App";
import { LocaleProvider } from "./i18n";
import "./styles/tokens.css";
import "./styles/styles.css";
import "./styles/motion.css";
import "./styles/esports.css";
import "./styles/news.css";
import "./styles/team-admin.css";
import "./styles/shell-esports.css";
import "./styles/surface.css";
import "./styles/guide.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <LocaleProvider>
        <App />
      </LocaleProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
