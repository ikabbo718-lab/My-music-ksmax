// Vercel serverless function: ফ্রি (ক্রিয়েটিভ কমন্স লাইসেন্সের) গান, Internet Archive থেকে।
//   /api/free-music?q=piano  -> খোঁজার ফলাফল
//   /api/free-music?id=XXXX  -> ওই আইটেমের mp3 লিংক
// এখানে কোনো এপিআই কী লাগে না।

function first(v) {
  return Array.isArray(v) ? String(v[0] || "") : String(v || "");
}

module.exports = async function handler(req, res) {
  try {
    const id = req.query.id ? String(req.query.id) : "";

    if (id) {
      if (!/^[A-Za-z0-9._-]{1,120}$/.test(id)) {
        return res.status(400).json({ error: "আইডি ঠিক নেই" });
      }
      const r = await fetch("https://archive.org/metadata/" + encodeURIComponent(id));
      if (!r.ok) return res.status(502).json({ error: "Internet Archive থেকে তথ্য আসেনি" });
      const d = await r.json();
      const files = (d.files || []).filter((f) => /\.mp3$/i.test(f.name || ""));
      if (!files.length) {
        return res.status(404).json({ error: "এই আইটেমে mp3 ফাইল নেই" });
      }
      const name = files[0].name;
      const url =
        "https://archive.org/download/" +
        encodeURIComponent(id) +
        "/" +
        name.split("/").map(encodeURIComponent).join("/");
      res.setHeader("Cache-Control", "s-maxage=3600");
      return res.status(200).json({ url: url, name: name });
    }

    const q = String(req.query.q || "")
      .replace(/[^\p{L}\p{N} ]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    if (!q) {
      return res.status(400).json({ error: "খোঁজার শব্দ দিন" });
    }

    const params = new URLSearchParams({
      q: "mediatype:(audio) AND licenseurl:(*creativecommons.org*) AND (" + q + ")",
      rows: "15",
      output: "json",
    });
    ["identifier", "title", "creator", "licenseurl"].forEach((f) => params.append("fl[]", f));
    params.append("sort[]", "downloads desc");

    const r = await fetch("https://archive.org/advancedsearch.php?" + params.toString());
    if (!r.ok) return res.status(502).json({ error: "Internet Archive সার্চ কাজ করেনি" });
    const d = await r.json();

    const items = ((d.response && d.response.docs) || [])
      .filter((x) => x.identifier)
      .map((x) => ({
        id: first(x.identifier),
        title: first(x.title) || first(x.identifier),
        creator: first(x.creator),
        license: first(x.licenseurl),
      }));

    res.setHeader("Cache-Control", "s-maxage=600");
    return res.status(200).json({ items: items });
  } catch (err) {
    return res.status(500).json({ error: "সার্ভারে সমস্যা হয়েছে" });
  }
};
