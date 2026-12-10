import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://tiendu.github.io",
  output: "static",
  trailingSlash: "ignore",
  markdown: {
    syntaxHighlight: {
      type: "shiki",
      excludeLangs: ["math", "mermaid"],
    },
  },
  integrations: [
    sitemap({
      filter(page) {
        return !page.includes("/tags/") && !page.includes("/categories/") &&
          !/^\/games\/unarrow\/?$/.test(new URL(page).pathname);
      },
      serialize(item) {
        return {
          ...item,
          url: item.url.replace(/\.html\/$/, ".html"),
        };
      },
    }),
  ],
});
