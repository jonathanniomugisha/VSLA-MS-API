const fs = require("node:fs/promises");
const path = require("node:path");

const root = __dirname;
const output = path.join(root, "dist");
const files = ["index.html", "styles.css", "app.js", "favicon.svg"];
const apiBaseUrl = process.env.API_BASE_URL || "";

async function build() {
  await fs.rm(output, { recursive: true, force: true });
  await fs.mkdir(output, { recursive: true });
  for (const file of files) {
    await fs.copyFile(path.join(root, file), path.join(output, file));
  }
  await fs.writeFile(
    path.join(output, "config.js"),
    "window.VSLA_CONFIG = { apiBaseUrl: " + JSON.stringify(apiBaseUrl) + " };\n",
    "utf8"
  );
  console.log("Built Circle frontend into frontend/dist");
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
