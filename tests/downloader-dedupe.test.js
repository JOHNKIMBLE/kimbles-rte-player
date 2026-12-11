const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  classifyExistingEpisode,
  parseFfmetadata,
  runYtDlpDownload
} = require("../src/lib/downloader");

describe("parseFfmetadata", () => {
  test("reads global tags, unescapes values and stops at chapter sections", () => {
    const tags = parseFfmetadata([
      ";FFMETADATA1",
      "title=Bobby Friction sits in",
      "date=2026-11-22T13:00:00Z",
      "episode_url=https://www.bbc.co.uk/sounds/play/m002abcd?x\\=1",
      "[CHAPTER]",
      "title=Track one"
    ].join("\n"));
    expect(tags.title).toBe("Bobby Friction sits in");
    expect(tags.date).toBe("2026-11-22T13:00:00Z");
    expect(tags.episode_url).toBe("https://www.bbc.co.uk/sounds/play/m002abcd?x=1");
  });
});

describe("classifyExistingEpisode", () => {
  const base = {
    fileMtimeMs: NaN,
    releaseDate: "2026-12-06",
    sourceUrl: "https://www.bbc.co.uk/programmes/m002new1",
    episodeUrl: "https://www.bbc.co.uk/programmes/m002new1"
  };

  test("same episode when an embedded URL matches", () => {
    expect(classifyExistingEpisode({
      ...base,
      tags: { episode_url: "https://bbc.co.uk/programmes/m002new1/", date: "2026-11-01" }
    })).toBe("same");
  });

  test("different episode when the embedded date differs", () => {
    expect(classifyExistingEpisode({
      ...base,
      tags: { date: "2026-11-22T13:00:00Z" }
    })).toBe("different");
  });

  test("same episode when the embedded date matches", () => {
    expect(classifyExistingEpisode({ ...base, tags: { date: "2026-12-06" } })).toBe("same");
  });

  test("different episode when URLs are known and none match", () => {
    expect(classifyExistingEpisode({
      ...base,
      releaseDate: "",
      tags: { source_url: "https://www.bbc.co.uk/programmes/m002old1" }
    })).toBe("different");
  });

  test("an untagged file written before the episode aired is a different episode", () => {
    expect(classifyExistingEpisode({
      ...base,
      tags: null,
      fileMtimeMs: Date.parse("2026-11-23T10:00:00Z")
    })).toBe("different");
  });

  test("unknown when nothing can tell them apart", () => {
    expect(classifyExistingEpisode({
      ...base,
      tags: {},
      fileMtimeMs: Date.parse("2026-12-06T20:00:00Z")
    })).toBe("unknown");
  });
});

describe("runYtDlpDownload existing-file handling", () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dl-dedupe-"));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const job = (overrides = {}) => ({
    sourceUrl: "https://www.bbc.co.uk/programmes/m002new1",
    episodeUrl: "https://www.bbc.co.uk/programmes/m002new1",
    title: "Bobby Friction sits in",
    outputDir: dir,
    audioFormat: "m4a",
    dedupeMode: "title-date",
    releaseDate: "2026-12-06",
    ...overrides
  });

  test("still skips when the existing file cannot be told apart", async () => {
    fs.writeFileSync(path.join(dir, "Bobby Friction sits in.m4a"), "not audio");
    const result = await runYtDlpDownload(job());
    expect(result.existing).toBe(true);
    expect(result.fileName).toBe("Bobby Friction sits in.m4a");
  });

  test("an older same-titled file defers to the dated filename for this episode", async () => {
    const older = path.join(dir, "Bobby Friction sits in.m4a");
    fs.writeFileSync(older, "not audio");
    const twoWeeksAgo = new Date("2026-11-22T15:00:00Z");
    fs.utimesSync(older, twoWeeksAgo, twoWeeksAgo);
    fs.writeFileSync(path.join(dir, "Bobby Friction sits in 2026-12-06.m4a"), "already got it");
    const result = await runYtDlpDownload(job());
    expect(result.existing).toBe(true);
    expect(result.fileName).toBe("Bobby Friction sits in 2026-12-06.m4a");
  });
});
