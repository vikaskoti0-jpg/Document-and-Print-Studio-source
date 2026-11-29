export type DesktopPrinter = {
  name: string;
  displayName?: string;
  description?: string;
  status?: number;
  isDefault?: boolean;
};

export type DesktopBridge = {
  getPrinters: () => Promise<DesktopPrinter[]>;
  getVersion: () => Promise<string>;
};

declare global {
  interface Window {
    studioDesktop?: DesktopBridge;
  }
}

export {};
