import fs from "node:fs";
import { normalizeKey, runtime, filmPage } from "./api/data.js";

const file = "data/runtimes.json";
const saved = JSON.parse(fs.readFileSync(file));
const snapshot = JSON.parse(fs.readFileSync("data/letterboxd-export.json"));
const events = JSON.parse(fs.readFileSync("data/activity.json"));
const year = new Intl.DateTimeFormat("en-US", {year:"numeric", timeZone:"America/New_York"}).format(new Date());
const links = new Map(snapshot.movies.map(m => [normalizeKey(m.name, m.year), m.filmUrl]));
const missing = new Map();
for (const item of [...snapshot.diary, ...events]) {
  if (!item.watchedDate?.startsWith(year + "-")) continue;
  const key = normalizeKey(item.name || item.title, item.year);
  if (!saved[key]) missing.set(key, links.get(key) || item.link);
}
const queue = [...missing];
let added = 0;
function save() {
  fs.writeFileSync(file, JSON.stringify(saved, Object.keys(saved).sort(), 2) + "\n");
}
async function worker() {
  while (queue.length) {
    const [key, link] = queue.shift();
    const minutes = runtime(await filmPage(link));
    if (minutes) {
      saved[key] = minutes;
      if (++added % 20 === 0) save();
    } else console.warn("Runtime unavailable", key);
  }
}
await Promise.all(Array.from({length: 4}, worker));
save();
console.log("Runtimes saved", added, "of", missing.size);
