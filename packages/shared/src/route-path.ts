type RouteParams<Template extends string> =
  Template extends `${string}{${infer Name}}${infer Rest}`
    ? Name | RouteParams<Rest>
    : never;

/** Fills the `{name}` segments of a route template, percent-encoding each value. */
export const fillRoute = <Template extends string>(
  template: Template,
  params: Record<RouteParams<Template>, string>,
): string => {
  let path: string = template;
  for (const [name, value] of Object.entries<string>(params)) {
    path = path.replaceAll(`{${name}}`, encodeURIComponent(value));
  }
  return path;
};
