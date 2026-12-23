import fs from "node:fs";
import { combineHistory, getRSSMovies } from "./api/data.js";

const file = "data/activity.json";
const archive = JSON.parse(fs.readFileSync(file, "utf8"));
const feed = await getRSSMovies(true);
const next = combineHistory(archive, feed);
const json = JSON.stringify(next, null, 2) + "\n";
if (json !== fs.readFileSync(file, "utf8")) fs.writeFileSync(file, json);
console.log("Feed entries", feed.length, "Archived entries", next.length);
