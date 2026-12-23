/** A CSS file a module imports (the desktop-pet World's panel styles); esbuild emits it as index.css. */
declare module '*.css';
/** A bundled image (the storefront's built-in fallback hero); esbuild copies it next to index.js and gives its address. */
declare module '*.webp' { const src: string; export default src; }
