import {defineConfig} from '@playwright/test';
export default defineConfig({
    testDir: './e2e', timeout: 60000, use: {baseURL: 'http://127.0.0.1:4181', screenshot: 'only-on-failure'},
    webServer: {command: 'node scripts/preview.mjs', url: 'http://127.0.0.1:4181/options.html', env: {PORT: '4181'}, reuseExistingServer: false},
    projects: [{name: 'desktop-dark', use: {viewport: {width: 1280, height: 900}, colorScheme: 'dark'}}, {name: 'mobile-light-reduced', use: {viewport: {width: 390, height: 844}, colorScheme: 'light', reducedMotion: 'reduce'}}]
});
