import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const output = path.join(root, "dist");

await mkdir(output, { recursive: true });
await cp(path.join(root, "public"), output, { recursive: true });
await mkdir(path.join(output, "data"), { recursive: true });

for (const file of ["sites.json", "invites.json", "reviews.json"]) {
  await cp(path.join(root, "data", file), path.join(output, "data", file));
}
