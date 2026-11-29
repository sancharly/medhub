# Manual pass on Safari and Edge (TASK-246, decision H-5; TS-020 TC-020.11, TS-021 TC-021.7)

Playwright runs Chromium, Firefox and WebKit. Safari (macOS) and Edge are SR-019 browsers that Playwright does not
drive, so a person repeats a short set of checks in each, against the same stack and the same objects, and records the
result in the table at the end. **Status on 2026-11-29: not executed** (the task was run on a host with no Safari or Edge
session available to the agent); the human or the QA owner records it before a release that claims SR-019.

## Before

1. A started stack from the branch under test, through the reverse proxy over HTTPS (the policy that ships), with a doctor
   of a group whose `dicom-viewer` module is enabled, a patient who consented, and one clinical entry per object
   below. Upload with the entry page's attachment form, or with the API with `upload.py`.
2. The objects are in `frontend/tests/dicom-reference/fixtures/` (`cases.json` lists their expected values).
   The 20-slice series is `fixtures/series20/` (upload it in one entry, in any order).
3. Note the browser name, version and operating system, and whether it is a managed profile with extensions (use a
   clean profile).
4. Reference renderings: `docs/design-outputs/tasks/TASK-246-verification-screenshots/` (Chromium, Firefox, WebKit).

## Checks (each browser)

| #   | Open                                                                                              | Expect                                                                                                                                                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `ct-evle`, `mr-evle`, `dx-evle`, `cr-evle`                                                        | An image, "Window width/center" as in `cases.json` (CT 400 / 40, MR 1200 / 600, DX 3000 / 2048, CR 800 / 512); 12 patches from dark to light in two rows, the "L" in the top left corner, a ramp strip at the bottom; the DX image is inverted (MONOCHROME1: low values bright). Same picture as the reference screenshot. |
| 2   | `ct-sv1`, `ct-jls`, `ct-j2k`, `ct-p14`, `mr-j2k`                                                  | The same picture as `ct-evle` / `mr-evle`.                                                                                                                                                                                                                                                                                 |
| 3   | `s757-full-nowindow-sv1`, `s757-narrow-nowindow-sv1`, `s1925-slope0p5-sv1`, `s1925-slope0p25-sv1` | Not black, not washed out: patches span black to white as in the reference screenshots.                                                                                                                                                                                                                                    |
| 4   | `baseline-refusal`                                                                                | "This study's encoding (1.2.840.10008.1.2.4.50) cannot be shown here", no image, a way back.                                                                                                                                                                                                                               |
| 5   | `damaged-sv1`, `damaged-j2k`                                                                      | Displayed with local errors and no message (the stated residual), or refused; record which. `damaged-jls` is refused ("The image could not be decoded") in the three automated engines.                                                                                                                                    |
| 6   | Series `series20`, open any slice                                                                 | "Slice i of 20"; with Home then Page Down, the eight cells at the top of the image read as the binary number i (bright = 1, most significant first), and Laterality in the panel is L for odd i, R for even i. Record any slice where they disagree.                                                                       |
| 7   | Controls on `ct-evle` (SR-018 AC 5)                                                               | Width + / Width −, Center + / Center −, Zoom + / −, the four pan arrows, Reset and the three mouse tools each change the picture and the status line as in Chromium; Reset returns to 400 / 40, 1.00x.                                                                                                                     |
| 8   | Developer tools console during all of the above                                                   | No Content-Security-Policy violation (Safari: Web Inspector console; Edge: DevTools).                                                                                                                                                                                                                                      |

To read grey levels instead of judging by eye, run this in the console while an image is shown (production build, no
hook; it fits and centres the image on the canvas, as `tests/e2e/series.pw.ts` does) and compare with `cases.json`
(`points[].grey`, within 1): replace `size` with 128 and give the patch centres.

```js
const [size, points] = [
  128,
  [
    [14, 46],
    [34, 46],
    [54, 46],
  ],
];
const canvas = document.querySelector('[aria-label="DICOM image"] canvas');
const copy = Object.assign(document.createElement("canvas"), {
  width: canvas.width,
  height: canvas.height,
});
const context = copy.getContext("2d", { willReadFrequently: true });
context.drawImage(canvas, 0, 0);
const s = Math.min(canvas.width / size, canvas.height / size);
const [ox, oy] = [(canvas.width - size * s) / 2, (canvas.height - size * s) / 2];
points.map(
  ([x, y]) =>
    context.getImageData(Math.round(ox + (x + 0.5) * s), Math.round(oy + (y + 0.5) * s), 1, 1)
      .data[0]
);
```

## Record

| Browser, version, OS | Date, tester | Checks 1 to 8 (pass, or what differed) | Screenshots |
| -------------------- | ------------ | -------------------------------------- | ----------- |
| Safari               |              |                                        |             |
| Edge                 |              |                                        |             |
