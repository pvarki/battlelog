import fetch, { Response } from "node-fetch";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicFeedUrl, readFeed } from "./reader.ts";

vi.mock("node-fetch", async (original) => ({
  ...(await original<typeof import("node-fetch")>()),
  default: vi.fn(),
}));
const http = vi.mocked(fetch);
const source = {
  url: "https://news.example.org/rss",
  validatorUrl: null,
  etag: null,
  lastModified: null,
};
const xml = (body: string) =>
  new Response(body, { headers: { "content-type": "application/xml", etag: '"one"' } });
beforeEach(() => http.mockReset());

describe("RSS reader", () => {
  it("uses the publisher ID before the URL, and distinguishes title-only items", async () => {
    http.mockResolvedValue(
      xml(`<rss version="2.0"><channel><title>News</title>
      <item><guid isPermaLink="false">001</guid><link>/story</link><title>Wind &amp; rain</title></item>
      <item><guid>002</guid><link>/story</link><title>Later story</title></item>
      <item><guid>001</guid><title>Repeated in feed</title></item>
      <item><title>First title only</title></item><item><title>Second title only</title></item>
      </channel></rss>`),
    );
    const result = await readFeed(source);
    if (result.unchanged) throw new Error("expected items");
    expect(result.items.map((item) => item.title)).toEqual([
      "Wind & rain",
      "Later story",
      "First title only",
      "Second title only",
    ]);
    expect(result.items[0]?.link).toBe("https://news.example.org/story");
    expect(result.items[0]?.published).toBeNull();
    expect(new Set(result.items.map((item) => item.key)).size).toBe(4);
  });

  it("accepts a subscription before its first item and preserves distinct article fragments", async () => {
    http.mockResolvedValueOnce(
      xml(`<feed xmlns="http://www.w3.org/2005/Atom"><title>Updates</title></feed>`),
    );
    expect(await readFeed(source)).toMatchObject({ unchanged: false, items: [], title: "Updates" });
    http.mockResolvedValueOnce(
      xml(
        `<rss version="2.0"><channel><title>News</title><item><title>A</title><link>/blog#first</link></item><item><title>B</title><link>/blog#second</link></item></channel></rss>`,
      ),
    );
    expect(await readFeed(source)).toMatchObject({
      items: [
        { link: "https://news.example.org/blog#first" },
        { link: "https://news.example.org/blog#second" },
      ],
    });
  });

  it("reads Atom timestamps and RDF item links", async () => {
    http.mockResolvedValueOnce(
      xml(`<feed xmlns="http://www.w3.org/2005/Atom"><title>Updates</title>
      <entry><id>urn:abc</id><title>Update</title><link href="/article"/><updated>2026-01-01T10:00:00Z</updated></entry></feed>`),
    );
    const atom = await readFeed(source);
    expect(atom).toMatchObject({
      items: [
        {
          title: "Update",
          link: "https://news.example.org/article",
          published: new Date("2026-01-01T10:00:00Z"),
        },
      ],
    });
    http.mockResolvedValueOnce(
      xml(`<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/">
      <channel rdf:about="urn:feed"><title>Updates</title></channel><item rdf:about="urn:item"><title>RDF story</title><link>https://news.example.org/item</link></item></rdf:RDF>`),
    );
    expect(await readFeed(source)).toMatchObject({
      items: [{ title: "RDF story", link: "https://news.example.org/item" }],
    });
  });

  it("sends stored validators only at the matching redirect target and preserves them on 304", async () => {
    const destination = "https://wire.example.org/rss";
    http
      .mockResolvedValueOnce(new Response("", { status: 301, headers: { location: destination } }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));
    const prior = {
      ...source,
      etag: '"one"',
      lastModified: "Fri, 04 Dec 2026 10:00:00 GMT",
      validatorUrl: destination,
    };
    expect(await readFeed(prior)).toEqual({
      unchanged: true,
      etag: prior.etag,
      lastModified: prior.lastModified,
      validatorUrl: destination,
    });
    const [first, second] = http.mock.calls;
    expect(first?.[1]?.headers).not.toHaveProperty("if-none-match");
    expect(second?.[1]?.headers).toHaveProperty("if-none-match", prior.etag);
    expect(second?.[1]?.headers).toHaveProperty("if-modified-since", prior.lastModified);
  });

  it("accepts only public HTTP(S) URLs and applies the same rule to redirects", async () => {
    for (const url of [
      "file:///tmp/feed",
      "https://reader@news.example.org/",
      "http://localhost/rss",
      "http://127.0.0.1/",
      "http://[::1]/",
      "http://feed.svc.cluster.local/",
    ]) {
      expect(publicFeedUrl(url)).toBeNull();
    }
    expect(publicFeedUrl("HTTPS://News.Example.org:443/rss?q=a#view")).toBe(
      "https://news.example.org/rss?q=a",
    );
    http.mockResolvedValueOnce(
      new Response("", { status: 302, headers: { location: "http://localhost/feed" } }),
    );
    await expect(readFeed(source)).rejects.toThrow("Only public");
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0]?.[1]).toMatchObject({
      redirect: "manual",
      size: 2 * 1024 * 1024,
      agent: expect.anything(),
      signal: expect.anything(),
    });
  });

  it("reports bad publisher responses without treating them as successful pulls", async () => {
    http
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(xml("<html>website</html>"));
    await expect(readFeed(source)).rejects.toThrow("HTTP 503");
    await expect(readFeed(source)).rejects.toThrow("could not be read");
  });
});
