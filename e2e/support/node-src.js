// Import app modules from src/ in Node-only unit specs (T-022). Playwright compiles them to
// CommonJS, so the webpack alias '@/x' is resolved here (to src/x(.js)) and '@/axios' (which needs
// the Vuex store and a browser) is swapped for ./axios-stub.js. Only '@/...' requests change.
const path = require('path');
const Module = require('module');
const { pathToFileURL } = require('url');

const SRC = path.join(__dirname, '..', '..', 'src');
const AXIOS_STUB = path.join(__dirname, 'axios-stub.js');

let registered = false;
function register() {
  if (registered) return;
  registered = true;
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function resolveAlias(request, ...rest) {
    if (request === '@/axios') return AXIOS_STUB;
    if (typeof request === 'string' && request.startsWith('@/')) {
      let file = path.join(SRC, request.slice(2));
      if (!path.extname(file)) file += '.js';
      return resolve.call(this, file, ...rest);
    }
    return resolve.call(this, request, ...rest);
  };
}

/** Load a module under src/, e.g. await loadSrc('anki.js'). */
async function loadSrc(rel) {
  register();
  return import(pathToFileURL(path.join(SRC, rel)).href);
}

/** The axios stub shared by every module loaded through loadSrc. */
async function axiosStub() {
  register();
  return require(AXIOS_STUB).instance;
}

module.exports = { loadSrc, axiosStub };
