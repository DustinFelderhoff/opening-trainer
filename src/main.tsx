import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import "cm-chessboard/assets/chessboard.css";
import "cm-chessboard/assets/extensions/markers/markers.css";
import "cm-chessboard/assets/extensions/arrows/arrows.css";
import "./index.css";
import App from "./App";

registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (!registration) {
      return;
    }
    const checkForUpdate = () => {
      void registration.update().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        checkForUpdate();
      }
    });
    window.addEventListener("focus", checkForUpdate);
  },
});

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Opening Trainer could not find its #root element.");
}

createRoot(rootElement).render(<App />);
