// Build stamp injected by vite.config.ts at build time, so a screenshot from a phone can tell
// which bundle it is actually running. Falls back to 'dev' when the define is absent.
declare const __BUILD_STAMP__: string;

export const BUILD_STAMP: string =
  typeof __BUILD_STAMP__ === 'string' && __BUILD_STAMP__ ? __BUILD_STAMP__ : 'dev';
