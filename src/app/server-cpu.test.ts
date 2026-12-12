import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The site's CPU meter (`src/shared/lib/server-cpu/`) counts an instance's CPU only when some
// entry point on it reports, and names it by who reported. So every server entry point reports,
// under its own name: a route handler `meterServerCpu("<its path>")` as its first statement.

const APP = join(process.cwd(), "src/app");
// eslint-disable-next-line security/detect-non-literal-fs-filename -- this repo's own source files, listed from its own app folder
const read = (file: string) => readFileSync(join(APP, file), "utf8");

const HANDLER = /^export (?:async )?function (?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/gm;

/** The parts a file's `meterServerCpu` calls name, a constant read through to its string. */
function reported(source: string): string[] {
  const constants = new Map([...source.matchAll(/^const (\w+) = "(.*)";$/gm)].map(([, name, value]) => [name, value]));
  return [...source.matchAll(/\bmeterServerCpu\(([^)]*)\)/g)].map(([, arg]) => /^"(.*)"$/.exec(arg)?.[1] ?? constants.get(arg) ?? arg);
}

describe("the server's CPU meter", () => {
  const routes = readdirSync(APP, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /(^|\/)route\.tsx?$/.test(file));

  it.each(routes)("%s reports from every handler, under its own path", (file) => {
    const source = read(file);
    const handlers = source.match(HANDLER) ?? [];
    expect(handlers.length).toBeGreaterThan(0);
    expect(reported(source)).toEqual(handlers.map(() => `/${file.replace(/\/route\.tsx?$/, "")}`));
  });

  it("hears page rendering and the proxy", () => {
    expect(reported(read("layout.tsx"))).toEqual(["pages"]);
    expect(reported(read("../proxy.ts"))).toEqual(["proxy"]);
  });
});
