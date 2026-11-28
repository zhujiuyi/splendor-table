import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  base: "./",
  plugins: [vue()],
  server: {
    proxy: { "/socket.io": { target: "http://127.0.0.1:4174", ws: true } },
  },
});
