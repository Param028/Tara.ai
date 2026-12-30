import type { TaraBridge } from './tara';

declare global {
  interface Window {
    taraBridge?: TaraBridge;
  }
}

export {};
