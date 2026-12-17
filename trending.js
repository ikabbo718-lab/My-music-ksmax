// Vercel serverless function: /api/trending?region=BD
// দেশ অনুযায়ী জনপ্রিয় গান। এতে কোটা খরচ খুব কম (১ ইউনিট)।

function decode(s) {
  return String(s || "")
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function thumb(t) {
  const x = t && (t.medium || t.high || t.default);
  return (x && x.url) || "";
}

module.exports = async function handler(req, res) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    return res.status(500).json({ error: "সার্ভারে YOUTUBE_API_KEY বসানো হয়নি" });
  }

  let region = String(req.query.region || "US").toUpperCase();
  if (!/^[A-Z]{2}$/.test(region)) region = "US";

  async function call(withCategory) {
    const p = new URLSearchParams({
      part: "snippet,status",
      chart: "mostPopular",
      regionCode: region,
      maxResults: "25",
      key: key,
    });
    if (withCategory) p.set("videoCategoryId", "10");
    const r = await fetch("https://www.googleapis.com/youtube/v3/videos?" + p.toString());
    const d = await r.json();
    return { ok: r.ok, d: d };
  }

  try {
    let result = await call(true);

    // কিছু দেশে মিউজিক চার্ট থাকে না, তখন সাধারণ চার্ট নেওয়া হয়
    if (!result.ok) {
      const e = result.d && result.d.error && result.d.error.errors && result.d.error.errors[0];
      if (e && e.reason === "videoChartNotFound") result = await call(false);
    }

    if (!result.ok) {
      const msg = (result.d.error && result.d.error.message) || "ইউটিউব এপিআই সমস্যা";
      return res.status(502).json({ error: msg });
    }

    const songs = (result.d.items || [])
      .filter((i) => !i.status || i.status.embeddable !== false)
      .map((i) => ({
        id: i.id,
        title: decode(i.snippet.title),
        channel: decode(i.snippet.channelTitle),
        thumbnail: thumb(i.snippet.thumbnails),
        kind: "yt",
      }));

    res.setHeader("Cache-Control", "s-maxage=1800, stale-while-revalidate=3600");
    return res.status(200).json({ songs });
  } catch (err) {
    return res.status(500).json({ error: "সার্ভারে সমস্যা হয়েছে" });
  }
};
