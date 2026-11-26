/// <reference types="vite/client" />

interface VaDesktopBridge {
  isDesktop: true;
  pickFolder?: (title?: string, startPath?: string) => Promise<string | null>;
  setTitleBarColors?: (bg: string, fg: string) => void;
}

interface Window {
  vaDesktop?: VaDesktopBridge;
}
