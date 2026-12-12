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
