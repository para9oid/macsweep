const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

const root = path.join(__dirname, "..");
const source = path.join(root, "src", "logo.svg");
const destination = path.join(root, "build", "macsweep.png");
fs.mkdirSync(path.dirname(destination), { recursive: true });

async function main() {
  await sharp(source).resize(1024, 1024).png().toFile(destination);
console.log("Generated build/macsweep.png");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
