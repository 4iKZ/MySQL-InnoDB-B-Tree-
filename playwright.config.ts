import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const resolveCachedChromiumExecutable = (): string | undefined => {
  const candidates: string[] = [];
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    candidates.push(path.join(localAppData, 'ms-playwright'));
  }
  candidates.push(path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright'));
  candidates.push(path.join(os.homedir(), '.cache', 'ms-playwright'));

  for (const base of candidates) {
    if (!fs.existsSync(base)) continue;
    const entries = fs.readdirSync(base).filter(name => /^chromium-\d+$/.test(name)).sort().reverse();
    for (const entry of entries) {
      const winExe = path.join(base, entry, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(winExe)) return winExe;
      const winExeLegacy = path.join(base, entry, 'chrome-win', 'chrome.exe');
      if (fs.existsSync(winExeLegacy)) return winExeLegacy;
      const linuxExe = path.join(base, entry, 'chrome-linux', 'chrome');
      if (fs.existsSync(linuxExe)) return linuxExe;
    }
  }
  return undefined;
};

const cachedExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || resolveCachedChromiumExecutable();

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    colorScheme: 'light',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    launchOptions: cachedExecutable ? { executablePath: cachedExecutable } : undefined,
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
  ],
  webServer: {
    command: 'npx vite --port 4173 --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
