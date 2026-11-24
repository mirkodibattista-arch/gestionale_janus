import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import "./modules/auth/auth.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

import "./modules/campus/campus.css";
import "./modules/enrollment/enrollment.css";

import "./modules/orientation-inbox/orientationInbox.css";
