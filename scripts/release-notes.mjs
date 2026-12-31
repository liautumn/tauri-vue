import fs from "node:fs";

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const packageJson = JSON.parse(fs.readFileSync("package.json", "utf8"));
const version = String(packageJson.version ?? "").trim();
if (!version) {
  console.error("package.json is missing a version");
  process.exit(1);
}

const changelog = fs.readFileSync("CHANGELOG.md", "utf8");
const headingPattern = new RegExp(`^##\\s+v?${escapeRegExp(version)}\\s*$`);
const section = [];
let collecting = false;

for (const line of changelog.split(/\r?\n/)) {
  if (/^##\s+/.test(line)) {
    if (collecting) break;
    if (headingPattern.test(line)) {
      collecting = true;
      continue;
    }
  }
  if (collecting) section.push(line);
}

const body = section.join("\n").trim();
if (!body) {
  console.error(`CHANGELOG.md is missing a section for version ${version}`);
  process.exit(1);
}

const githubOutput = process.env.GITHUB_OUTPUT;
if (githubOutput) {
  fs.appendFileSync(githubOutput, `releaseBody<<EOF_CHANGELOG\n${body}\nEOF_CHANGELOG\n`);
} else {
  console.log(body);
}
