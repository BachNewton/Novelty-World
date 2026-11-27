import { describe, expect, it } from "vitest";
import { CHARACTERS } from "./characters";

describe("the roster", () => {
  it("gives every character its own id and its own file, though two packs name a file alike", () => {
    expect(new Set(CHARACTERS.map((c) => c.id)).size).toBe(CHARACTERS.length);
    expect(new Set(CHARACTERS.map((c) => c.url)).size).toBe(CHARACTERS.length);
  });
});
