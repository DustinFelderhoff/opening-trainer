/** Plain-word copy for the opt-in human-like Play on opponent. Each string is 110 chars or less. */
export const maiaCopy = {
  humanLabel: "Human-like",
  humanMeta: "1500",
  humanIntro: "Plays about 1500 and makes moves more like a person.",
  humanDownloadHint: "Download once to use it; it stays on this device for offline play.",
  humanDownload: "Download human-like (42 MB)",
  humanDownloading: (loadedMb: number, totalMb: number) =>
    `Downloading… ${loadedMb} of ${totalMb} MB`,
  humanFailed: "Download failed. Check your connection and try again.",
  humanRetry: "Try again",
  humanReady: "Downloaded. Works offline. Takes about 42 MB on this device.",
  humanRemove: "Remove download",
  humanRemoving: "Removing…",
  humanUnsupported: "This browser cannot run the human-like opponent.",
  humanFallback: "Until it is downloaded, Easy plays instead.",
  humanProgressLabel: "Human-like opponent download progress",
} as const;

/** About & credits entries for the human-like opponent (MIT notices). */
export const maiaCredits = {
  maia2Title: "Maia-2 human-like opponent",
  maia2Lines: [
    "MIT licence, by CSSLab, University of Toronto (CSSLab/maia2).",
    "Weights released under MIT; converted copy shipped for the opt-in opponent.",
    "Paper: Tang et al., NeurIPS 2024, arXiv:2409.20553.",
  ],
  portTitle: "maia2-onnx",
  portLines: [
    "MIT licence, by Antoine Tamano (IndieFoundry).",
    "ONNX conversion and TypeScript move encoder/decoder; CSSLab MIT notice kept in NOTICE.",
  ],
  ortTitle: "onnxruntime-web",
  ortLines: [
    "MIT licence, by Microsoft Corporation.",
    "Runs the human-like opponent on this device; loaded only after you download it.",
  ],
} as const;
