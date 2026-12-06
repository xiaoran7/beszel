import { defineConfig } from "vite"
import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react-swc"
import { lingui } from "@lingui/vite-plugin"

export default defineConfig({
	base: "./",
	server: {
		proxy: {
			"/api": {
				target: process.env.VITE_DEV_HUB_URL || "http://127.0.0.1:8090",
				changeOrigin: true,
				secure: false,
			},
			"/_": {
				target: process.env.VITE_DEV_HUB_URL || "http://127.0.0.1:8090",
				changeOrigin: true,
				secure: false,
			},
		},
	},
	plugins: [
		react({
			plugins: [["@lingui/swc-plugin", {}]],
		}),
		lingui(),
		tailwindcss(),
	],
	esbuild: {
		legalComments: "external",
	},
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "./src"),
		},
	},
})
