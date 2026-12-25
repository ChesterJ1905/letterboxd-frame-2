import fs from "node:fs";
import { combineHistory, getRSSMovies, refreshLists } from "./api/data.js";

const file = "data/activity.json";
const archive = JSON.parse(fs.readFileSync(file, "utf8"));
const refs = [];
const feed = await getRSSMovies(true, refs);
const next = combineHistory(archive, feed);
const json = JSON.stringify(next, null, 2) + "\n";
if (json !== fs.readFileSync(file, "utf8")) fs.writeFileSync(file, json);
console.log("Feed entries", feed.length, "Archived entries", next.length);

const snapshot = JSON.parse(fs.readFileSync("data/letterboxd-export.json"));
const { lists } = await refreshLists(snapshot, new Map(), refs);
const catalog = lists.map(({ id, pageURL, name }) => ({ url: id, pageURL, name }));
fs.writeFileSync("data/lists.json", JSON.stringify(catalog, null, 2) + "\n");
console.log("Tracked lists", catalog.length);
