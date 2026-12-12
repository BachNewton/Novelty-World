/** Standing for an argument that wasn't given. */
const NOT_GIVEN = {};

/**
 * What `make` makes, once for each set of the things it's made from: a car's nodes for the sun and haze it's seen in.
 * three keys a shader, its build and its pipeline by a material's very nodes, so materials that share them compile
 * nothing after the first. Each is let go with what it was made from.
 */
export function madeOnce<From extends readonly (object | undefined)[], Made>(make: (...from: From) => Made): (...from: From) => Made {
  interface Found {
    next: WeakMap<object, Found>;
    made?: { value: Made };
  }
  const root: Found = { next: new WeakMap() };
  return (...from) => {
    let found = root;
    for (const part of from) {
      const key = part ?? NOT_GIVEN;
      let next = found.next.get(key);
      if (!next) found.next.set(key, (next = { next: new WeakMap() }));
      found = next;
    }
    found.made ??= { value: make(...from) };
    return found.made.value;
  };
}
