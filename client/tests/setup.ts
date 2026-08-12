import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Ensure each test starts with a clean DOM (vitest runs with globals: true,
// which also enables RTL auto-cleanup; this explicit hook makes it certain).
afterEach(() => {
  cleanup();
});
