/// <reference types="vite/client" />

import { ApiLiteAPI } from './bridge/tauriBridge';

declare global {
  interface Window {
    ApiLiteAPI: ApiLiteAPI;
  }
}
