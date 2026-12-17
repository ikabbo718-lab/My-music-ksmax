// Vercel serverless function: /api/search?q=গানের নাম
// ইউটিউব এপিআই কী কোডে লেখা নেই। Vercel-এর Environment Variables থেকে আসে (নাম: YOUTUBE_API_KEY)।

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

  const q = String(req.query.q || "").trim().slice(0, 100);
  if (!q) {
    return res.status(400).json({ error: "খোঁজার শব্দ দিন" });
  }

  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoCategoryId: "10",
    videoEmbeddable: "true",
    maxResults: "15",
    q: q,
    key: key,
  });

  try {
    const response = await fetch("https://www.googleapis.com/youtube/v3/search?" + params.toString());
    const data = await response.json();

    if (!response.ok) {
      const msg = (data.error && data.error.message) || "ইউটিউব এপিআই সমস্যা";
      return res.status(502).json({ error: msg });
    }

    const songs = (data.items || [])
      .filter((i) => i.id && i.id.videoId)
      .map((i) => ({
        id: i.id.videoId,
        title: decode(i.snippet.title),
        channel: decode(i.snippet.channelTitle),
        thumbnail: thumb(i.snippet.thumbnails),
        kind: "yt",
      }));

    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json({ songs });
  } catch (err) {
    return res.status(500).json({ error: "সার্ভারে সমস্যা হয়েছে" });
  }
};
