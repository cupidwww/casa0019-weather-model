import { defineConfig } from "vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
    base: process.env.BASE ?? "/",
    build: { target: "esnext", chunkSizeWarningLimit: 8000 },
    server: { host: true },
    preview: { host: true },
    plugins: [
        process.env.NO_HTTPS ? null : basicSsl(),
        viteStaticCopy({
            targets: [
                { src: "node_modules/@8thwall/engine-binary/dist", dest: "external/xr", rename: { stripBase: 4 } },
                { src: "node_modules/@8thwall/xrextras/dist", dest: "external/xrextras", rename: { stripBase: 4 } }
            ]
        }),

        VitePWA({
            registerType: "autoUpdate",
            manifest: {
                name: "City Weather Model AR",
                short_name: "City AR",
                description: "AR twin of the 3D-printed city weather model, driven by live MQTT weather data.",
                theme_color: "#121417",
                background_color: "#121417",
                display: "standalone",
                orientation: "portrait",
                icons: [
                    { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
                    { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }
                ]
            },
            workbox: {
                maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
                globPatterns: ["**/*.{js,css,html,png,jpg,svg,json,glb,wasm}"],
                globIgnores: ["**/xr-face.js"]
            }
        })
    ]
});
