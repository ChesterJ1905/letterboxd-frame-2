import { filmPage, runtime } from "./data.js";

// The archive stays in the browser. Only public film IDs are needed here.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const ids = req.body;
  if (!Array.isArray(ids) || !ids.length || ids.length > 8 ||
      !ids.every(id => typeof id === "string" && /^[a-zA-Z0-9]{1,16}$/.test(id))) {
    return res.status(400).end();
  }
  const rows = await Promise.all([...new Set(ids)].map(async id => {
    const html = await filmPage("https://boxd.it/" + id);
    const poster = html?.match(/"image"\s*:\s*"(https:\/\/a\.ltrbxd\.com\/resized\/(?:film-poster|sm\/upload)\/[^"]+)"/)?.[1];
    return { id, poster, runtime: runtime(html) };
  }));
  return res.status(200).json(rows);
}
