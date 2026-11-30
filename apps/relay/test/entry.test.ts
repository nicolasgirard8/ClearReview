import { expect, it } from "vitest";
import * as entry from "../src/index.js";

it("le module principal n'exporte que le handler (exigence du runtime Workers)", () => {
  expect(Object.keys(entry)).toEqual(["default"]);
  expect(typeof entry.default.fetch).toBe("function");
});
