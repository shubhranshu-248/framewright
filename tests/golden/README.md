# Golden-frame tests

Reference-image tests for the render pipeline. Every frame the engine draws
is compared to a known-good reference by SSIM and PSNR.

## How it works

1. The engine renders a chosen frame of a fixture project.
2. The harness (`src/harness.ts`) compares pixels to `references/<name>.png`.
3. If no reference exists (first run), the actual image becomes the reference.
4. If the comparison fails (SSIM < 0.99 or PSNR < 40 dB), the test fails and
   the actual + diff images are saved to `actual/` and `diff/` (gitignored).

## Running

From Playwright (on the owner's PC with real WebGPU):
```bash
npx playwright test tests/e2e/golden.spec.ts
```

Headless in CI (software WebGPU):
```bash
# CI workflow runs golden tests with --project=golden
```

## Updating references

When a visual change is intentional, delete the old reference and re-run.
The new actual image becomes the reference. Review the diff before committing.
