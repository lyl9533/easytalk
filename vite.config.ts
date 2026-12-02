/// <reference types="vitest" />
import { defineConfig } from 'vite';
import { resolve } from 'path';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'child_process';
import { readFileSync } from 'node:fs';
import { APP_NAME, REPOSITORY_URL, SITE_URL } from './src/config';

const getBuildInfo = () => {
    const now = new Date();
    const month = (now.getMonth() + 1).toString().padStart(2, '0');
    const day = now.getDate().toString().padStart(2, '0');
    const hours = now.getHours().toString().padStart(2, '0');
    const minutes = now.getMinutes().toString().padStart(2, '0');
    const buildDate = `${month}${day}${hours}${minutes}`;

    let commitUrl = '';
    try {
        const commitHash = process.env.GITHUB_SHA ?? execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
        commitUrl = `${REPOSITORY_URL}/commit/${commitHash}`;
    } catch {
        commitUrl = REPOSITORY_URL;
    }

    return { buildDate, commitUrl };
};

const { buildDate, commitUrl } = getBuildInfo();

export default defineConfig(({ command, isPreview }) => ({
    base: process.env.VITE_BASE_PATH ?? (command === 'build' || isPreview ? new URL(SITE_URL).pathname : '/'),
    root: 'src',
    publicDir: '../public',
    define: {
        __APP_BUILD_DATE__: JSON.stringify(buildDate),
        __APP_COMMIT_URL__: JSON.stringify(commitUrl),
    },
    build: {
        outDir: '../dist',
        emptyOutDir: true,
    },
    plugins: [
        {
            name: 'easytalk-brand-and-license',
            transformIndexHtml: {
                order: 'pre',
                handler: html => html.replace(/%(APP_NAME|REPOSITORY_URL|SITE_URL)%/g,
                    (_, key: 'APP_NAME' | 'REPOSITORY_URL' | 'SITE_URL') => ({ APP_NAME, REPOSITORY_URL, SITE_URL })[key]),
            },
            generateBundle() {
                this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source: readFileSync(resolve(__dirname, 'LICENSE')) });
            },
        },
        VitePWA({
            registerType: 'autoUpdate',
            injectRegister: false,

            manifest: {
                name: APP_NAME,
                short_name: APP_NAME,
                description: 'Bilingual offline shadowing practice with browser-local recordings.',
                start_url: '.',
                display: 'standalone',
                background_color: '#212529',
                theme_color: '#43b6fd',
                lang: 'en',
                scope: './',
                icons: [
                    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
                    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
                ],
            },

            workbox: {
                // Use the versioned precache for navigation to avoid serving stale HTML with a new app bundle.
                globPatterns: ['**/*.{js,css,mp3,png,json,ico,html,webmanifest,woff2,webp,txt}'],
                navigateFallback: 'index.html',
                skipWaiting: true,
                clientsClaim: true,
            }
        })
    ],
    test: {
        globals: true,
        environment: 'jsdom',
        setupFiles: './tests/setup.ts',
        include: ['./tests/**/*.test.ts'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'text-summary', 'json-summary', 'html'],
            reportsDirectory: resolve(__dirname, './coverage'),
        },
    },
}));
