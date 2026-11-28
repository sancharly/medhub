// Stands in for `xmlbuilder2` in the browser build. `@kitware/vtk.js` (a dependency of Cornerstone core)
// imports `create` in its XML reader and writer, which the viewer never calls (it shows one DICOM
// object; nothing is read or written as XML). The real package brings the CommonJS `@oozcitak/*`
// libraries, whose circular `require`s the bundler orders differently from one build to the next: in a
// Docker build of TASK-103 the viewer chunk threw "Object.defineProperty called on non-object" while
// it was evaluated and the route could not load, although the same sources built elsewhere loaded
// (found by the TASK-103 smoke run). `vite.config.ts` aliases `xmlbuilder2` to this file.
export function create(): never {
  throw new Error("XML is not supported in the DICOM viewer");
}
