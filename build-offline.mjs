import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = path.dirname(fileURLToPath(import.meta.url));
const read = name => fs.readFileSync(path.join(root, name), "utf8");
const target = path.resolve(process.argv[2] || "Causal Memory.html");
if (target === path.join(root,"index.html")) throw new Error("Choose an output file other than the source index.html.");

function filesUnder(dir) {
  return fs.readdirSync(path.join(root,dir), { withFileTypes:true })
    .flatMap(entry => entry.isDirectory() ? filesUnder(dir + "/" + entry.name) : [dir + "/" + entry.name]);
}

const archive = {};
for (const file of filesUnder("data")) {
  // The supplied note files are already base64-encoded gzip streams.
  archive[file] = file.endsWith(".txt") ? read(file).trim() : gzipSync(fs.readFileSync(path.join(root,file)), {level:9}).toString("base64");
}

const imports = {};
for (const file of filesUnder("js").filter(name => name.endsWith(".js"))) {
  const code = read(file).replace(/from "(\.\/[^"]+\.js)"/g, (_, dependency) => 'from "cm/' + path.basename(dependency) + '"');
  imports["cm/" + path.basename(file)] = "data:text/javascript;base64," + Buffer.from(code).toString("base64");
}

const css = read("css/site.css")
  .replace(/@import url\("\.\/([a-z-]+\.css)"\);/g, (_, name) => read("css/" + name))
  .replace(/url\("\.\.\/(fonts\/[^"]+)"\)/g, (_, font) => 'url("data:font/woff2;base64,' + fs.readFileSync(path.join(root,font)).toString("base64") + '")');

const html = read("index.html").replace('<link rel="stylesheet" href="css/site.css">', () => "<style>" + css + "</style>")
  .replace('<link rel="stylesheet" href="css/atlas.css">', () => "<style>" + read("css/atlas.css") + "</style>")
  .replace('<link rel="stylesheet" href="css/train-figure.css">', () => "<style>" + read("css/train-figure.css") + "</style>")
  .replace('<link rel="stylesheet" href="css/pair.css">', () => "<style>" + read("css/pair.css") + "</style>")
  .replace('<script type="module" src="js/main.js"></script>', () => [
    "<script>window.CM_ARCHIVE=" + JSON.stringify(archive) + ";</script>",
    '<script type="importmap">' + JSON.stringify({imports}) + "</script>",
    '<script type="module">import "cm/main.js";</script>',
  ].join("\n"));
fs.writeFileSync(target,html);
console.log("Created",target);
