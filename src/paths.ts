export const skip = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "coverage",
  ".turbo",
  ".venv",
  ".output",
  ".cache",
]);
export const isCode = (name: string) => /\.[cm]?[jt]sx?$/.test(name);
// Marketing pages and email templates are audit-only, never rewritten.
export const isContent = (name: string) =>
  /\.(?:html?|mdx?|vue|svelte|astro|liquid|mjml|txt|ya?ml|json)$/i.test(name) &&
  !/(?:^|\/)(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml)$/.test(
    name,
  );
export const isSource = (name: string) => isCode(name) || isContent(name);
