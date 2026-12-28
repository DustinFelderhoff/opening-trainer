import { createRoot } from "react-dom/client";
import { registerServiceWorker } from "./lib/swRegistration";
import { startInstallPromptCapture } from "./lib/installPrompt";
import { scheduleLondonWarmup } from "./lib/londonWarmup";
import "./chessboard-subset.css";
import "./index.css";
import App from "./App";

startInstallPromptCapture();
registerServiceWorker();

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Opening Trainer could not find its #root element.");
}

createRoot(rootElement).render(<App />);
scheduleLondonWarmup();
