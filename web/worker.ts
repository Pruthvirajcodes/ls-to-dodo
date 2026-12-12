import { migrate, type Input } from "../src/migrate";
import { parseMapping } from "../src/mapping";
self.onmessage = ({ data }: { data: { inputs: Input[]; map: string } }) => {
  try {
    postMessage({
      report: migrate(data.inputs, parseMapping(JSON.parse(data.map || "{}"))),
    });
  } catch (e) {
    postMessage({
      error:
        e instanceof SyntaxError
          ? "Invalid mapping JSON. Check the variant map."
          : e instanceof Error
            ? e.message
            : "Could not migrate these files.",
    });
  }
};
