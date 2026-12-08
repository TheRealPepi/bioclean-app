import { expect, test } from "vitest";
import { LOGO_MAX_HEIGHT, logoProblem, storedLogoSize } from "./logo";

test("a logo is square or horizontal, up to four times as wide as it is tall", () => {
  expect(logoProblem({ width: 500, height: 500 })).toBeNull();
  expect(logoProblem({ width: 1200, height: 300 })).toBeNull();
  // A little taller than a square is still fine.
  expect(logoProblem({ width: 300, height: 400 })).toBeNull();

  expect(logoProblem({ width: 300, height: 401 })).toContain("demasiado alto");
  expect(logoProblem({ width: 1201, height: 300 })).toContain("demasiado alargado");
});

test("a logo has at least 120 px on each side", () => {
  expect(logoProblem({ width: 480, height: 120 })).toBeNull();
  expect(logoProblem({ width: 120, height: 160 })).toBeNull();

  expect(logoProblem({ width: 476, height: 119 })).toContain("muy pequeño (476 × 119 px)");
  expect(logoProblem({ width: 119, height: 150 })).toContain("muy pequeño");
  // The shape is what's wrong with a banner, whatever its size.
  expect(logoProblem({ width: 800, height: 80 })).toContain("demasiado alargado");
});

test("an image without a size is not a logo", () => {
  expect(logoProblem({ width: 0, height: 0 })).toContain("No se pudo leer");
  expect(logoProblem({ width: NaN, height: 200 })).toContain("No se pudo leer");
});

test("a big logo is stored smaller, and still passes the rules", () => {
  expect(storedLogoSize({ width: 4000, height: 1000 })).toEqual({ width: 960, height: 240 });
  expect(storedLogoSize({ width: 2000, height: 2000 })).toEqual({ width: 240, height: 240 });
  // One that is already small enough keeps its size.
  expect(storedLogoSize({ width: 600, height: 150 })).toEqual({ width: 600, height: 150 });

  for (const size of [
    { width: 3999, height: 1001 },
    { width: 751, height: 1000 },
    { width: 1333, height: 1777 },
    { width: 4096, height: 1024 },
  ]) {
    expect(logoProblem(size)).toBeNull();
    const stored = storedLogoSize(size);
    expect(stored.height).toBe(LOGO_MAX_HEIGHT);
    expect(logoProblem(stored)).toBeNull();
  }
});
