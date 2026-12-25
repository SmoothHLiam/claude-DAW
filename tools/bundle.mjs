// A tiny bundler for our own modules (named imports and exports only).
// AudioWorklets can't load modules that import other modules in every browser, so the engine
// is folded into one script. The server does this on the fly; `npm run build` writes dist/.
import { readFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';

export function bundle(entry, { root = process.cwd() } = {}) {
  const seen = new Map();
  const order = [];
  const visit = (file) => {
    if (seen.has(file)) return seen.get(file);
    const id = 'm' + seen.size;
    seen.set(file, id);
    let src = readFileSync(file, 'utf8');
    const exp = [];
    src = src.replace(/^import\s*(?:\{([^}]*)\}\s*from\s*)?['"]([^'"]+)['"];?/gm, (_, names, path) => {
      const dep = visit(resolve(dirname(file), path));
      return names === undefined ? '' : `const {${names.replace(/\bas\b/g, ':').replace(/\s+/g, ' ')}} = ${dep};`;
    });
    src = src.replace(/^export\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?/gm, (_, names, path) => {
      const dep = visit(resolve(dirname(file), path));
      return names.split(',').map((n) => n.trim()).filter(Boolean).map((n) => {
        const [a, b] = n.split(/\s+as\s+/);
        exp.push([b || a, `${dep}.${a}`]);
        return '';
      }).join('');
    });
    src = src.replace(/^export\s+(async\s+)?(function\*?|class|const|let)\s+([A-Za-z_$][\w$]*)/gm, (_, as, kind, name) => {
      exp.push([name, name]);
      return `${as || ''}${kind} ${name}`;
    });
    src = src.replace(/^export\s*\{([^}]*)\};?/gm, (_, names) => {
      for (const n of names.split(',').map((x) => x.trim()).filter(Boolean)) {
        const [a, b] = n.split(/\s+as\s+/);
        exp.push([b || a, a]);
      }
      return '';
    });
    if (/^export\s/m.test(src)) throw new Error(`bundle: unsupported export in ${file}`);
    order.push(`// ${relative(root, file)}\nconst ${id} = (() => {\n${src}\nreturn { ${exp.map(([k, v]) => (k === v ? k : `${k}: ${v}`)).join(', ')} };\n})();`);
    return id;
  };
  visit(resolve(root, entry));
  return `(() => {\n'use strict';\n${order.join('\n')}\n})();\n`;
}
