import type { StampdBridgeApi } from '../preload/index';

declare global {
  interface Window {
    stampd: StampdBridgeApi;
  }
}

export {};
