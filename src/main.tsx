import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./app/App";
import { LocaleProvider } from "./i18n";
import "./styles/tokens.css";
import "./styles/styles.css";
import "./styles/guide.css";
import "./styles/motion.css";
import "./styles/art.css";
import "./styles/shell.css";
import "./styles/design.css";
import "./styles/banner.css";
import "./styles/ticker.css";
import "./styles/news.css";
import "./styles/cards.css";
import "./styles/home.css";
import "./styles/funnel.css";
import "./styles/profile.css";
import "./styles/ext-moderation.css";
import "./styles/ext-competition.css";
import "./styles/pro-core.css";
import "./styles/ext-game-accounts.css";
import "./styles/ext-checkin.css";
import "./styles/team-roster.css";
import "./styles/lineups.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <LocaleProvider>
        <App />
      </LocaleProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
