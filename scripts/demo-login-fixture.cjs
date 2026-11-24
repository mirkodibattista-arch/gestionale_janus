const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");

// Read the public demo fixture already documented in the base repository.
const readme = readFileSync(resolve(__dirname, "../README.md"), "utf8");
const password = readme.match(/^Password di prova comune: \*\*`([^`]+)`\*\*/m)?.[1];
if (!password) throw new Error("Password dimostrativa non trovata nel README.");
module.exports = password;
