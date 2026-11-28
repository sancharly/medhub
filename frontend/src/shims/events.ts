// Stands in for Node's `events` in the browser. `@kitware/vtk.js` (a dependency of Cornerstone core)
// bundles `xmlbuilder2`, whose callback builder extends `EventEmitter` while its module is evaluated.
// Vite and esbuild map the Node builtin `events` to an empty module for the browser, so evaluating
// the viewer chunk threw "Class extends value undefined" (TASK-102 smoke run; in `npm run dev` too,
// QA-R2-1 of TASK-102). `vite.config.ts` aliases `events` to this file for the build and for the dev
// server's dependency pre-bundle. The viewer never builds XML, so an empty class is enough; no
// `events` package is added.
export class EventEmitter {}
export default EventEmitter;
