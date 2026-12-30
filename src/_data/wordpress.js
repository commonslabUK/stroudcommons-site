// The address of the WordPress blog, for the sign-up form. It's set in tools/wordpress.json,
// which the article copying uses too, so there's one place to change if WordPress moves.
import fs from "node:fs";

export default () => ({ site: JSON.parse(fs.readFileSync("tools/wordpress.json", "utf8")).site.replace(/\/+$/, "") });
