// Turns the two ES module files of three.js into one classic <script> that sets window.THREE.
// Usage: node to-classic.js <three.core.js> <three.module.js> <out.js>
const fs = require('fs');
const [corePath, modulePath, outPath] = process.argv.slice(2);
const names = list => list.split(',').map(s => s.trim()).filter(Boolean).map(s => {
  const m = s.split(/\s+as\s+/); return { local: m[0], exported: m[1] || m[0] };
});
function convert(src) {
  const lines = src.split('\n'); const out = []; let imports = null; const exports = [];
  for (const line of lines) {
    let m;
    if ((m = line.match(/^import \{([^}]*)\} from '\.\/three\.core\.js';\s*$/))) { imports = names(m[1]); continue; }
    if (/^export \{[^}]*\} from /.test(line)) continue;          // re-exports: covered by merging core
    if ((m = line.match(/^export \{([^}]*)\};\s*$/))) { exports.push(...names(m[1])); continue; }
    if (/^\s*(import|export)\b/.test(line)) throw new Error('Unhandled line: ' + line.slice(0, 120));
    out.push(line);
  }
  return { body: out.join('\n'), imports, exports };
}
const core = convert(fs.readFileSync(corePath, 'utf8'));
const mod = convert(fs.readFileSync(modulePath, 'utf8'));
const ret = ex => 'return {\n' + ex.map(e => `\t${e.exported}: ${e.local},`).join('\n') + '\n};';
const out = `/* three.js r187 as one classic script (generated from three.core.js and three.module.js
 * by tools/to-classic.js). Sets window.THREE. Original license: see LICENSE. */
(function (global) {
'use strict';
const __core = (function () {
${core.body}
${ret(core.exports)}
})();
const __module = (function () {
const { ${mod.imports.map(i => i.local === i.exported ? i.local : `${i.local}: ${i.exported}`).join(', ')} } = __core;
${mod.body}
${ret(mod.exports)}
})();
global.THREE = Object.assign({}, __core, __module);
})(typeof globalThis !== 'undefined' ? globalThis : this);
`;
fs.writeFileSync(outPath, out);
console.log('core exports', core.exports.length, 'module exports', mod.exports.length, 'imports', mod.imports.length);
