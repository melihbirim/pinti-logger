// Cloudflare Workers only run WebAssembly that is deployed as a file.
import module from './core.wasm';
export const load = () => module;
