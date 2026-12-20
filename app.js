const startInput = document.getElementById("startDate");
const endInput = document.getElementById("endDate");
const hourButtons = [...document.querySelectorAll("#hourButtons button")];
const rangeButtons = [...document.querySelectorAll("#rangeButtons button")];
const resultCount = document.getElementById("resultCount");
const player = document.getElementById("player");
const frame = document.getElementById("frame");
const empty = document.getElementById("empty");
const frameTime = document.getElementById("frameTime");
const frameName = document.getElementById("frameName");
const scrubber = document.getElementById("scrubber");
const scrubStart = document.getElementById("scrubStart");
const scrubPos = document.getElementById("scrubPos");
const scrubEnd = document.getElementById("scrubEnd");

const FILE_HOST = "https://files.tdp-smartcity.pref.tochigi.lg.jp";
const ARCHIVE_PREFIX = "public/tochigi/road_cctv/042_kawamata/archive/";

let images = [];
let visible = [];
let index = 0;
let currentName = "";
let followLatest = true;
let wheelAccum = 0;
let showToken = 0;
let archiveStart = "";
let archiveEnd = "";
let selectedRange = "month";
let loadToken = 0;
const selectedHours = new Set();
const preloadCache = new Map();
const dayCache = new Map();

function parseCapturedAt(value) {
  return new Date(value);
}

function labelFor(image) {
  const slot = image.slotHour == null ? "" : ` / ${image.slotHour}時に最も近い画像`;
  return `${image.date} ${image.time}${slot}`;
}

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftMonths(dateText, deltaMonths) {
  const [year, month, day] = dateText.split("-").map(Number);
  const target = new Date(year, month - 1 + deltaMonths, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return formatDate(target);
}

function defaultStartDate(earliest, latest) {
  const monthAgo = shiftMonths(latest, -1);
  return monthAgo < earliest ? earliest : monthAgo;
}

function shiftDays(dateText, deltaDays) {
  const date = new Date(`${dateText}T00:00:00`);
  date.setDate(date.getDate() + deltaDays);
  return formatDate(date);
}

function rangeFor(kind) {
  const end = archiveEnd;
  if (kind === "day") return { start: end, end };
  if (kind === "week") {
    const start = shiftDays(end, -6);
    return { start: start < archiveStart ? archiveStart : start, end };
  }
  return { start: defaultStartDate(archiveStart, end), end };
}

function syncRangeButtons() {
  rangeButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.range === selectedRange);
  });
}

function applySelectedRange() {
  if (!selectedRange || !archiveEnd) return;
  const range = rangeFor(selectedRange);
  startInput.value = range.start;
  endInput.value = range.end;
  syncRangeButtons();
}

function eachDate(start, end) {
  const dates = [];
  const cursor = new Date(`${start}T00:00:00`);
  const last = new Date(`${end}T00:00:00`);
  while (cursor <= last) {
    dates.push(formatDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

function closestImage(dayImages, day, hour, used) {
  const target = new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+09:00`).getTime();
  let best = null;
  let bestDiff = Infinity;
  for (const image of dayImages) {
    if (used.has(image.name)) continue;
    const diff = Math.abs(parseCapturedAt(image.capturedAt).getTime() - target);
    if (diff < bestDiff) {
      best = image;
      bestDiff = diff;
    }
  }
  return best;
}

function filteredImages() {
  const start = startInput.value;
  const end = endInput.value;
  if (!start || !end) return [];

  const inRange = images.filter((image) => image.date >= start && image.date <= end);
  if (selectedHours.size === 0) return inRange;

  const hours = [...selectedHours].sort((a, b) => a - b);
  const picked = [];
  for (const day of eachDate(start, end)) {
    const dayImages = inRange.filter((image) => image.date === day);
    const used = new Set();
    for (const hour of hours) {
      const match = closestImage(dayImages, day, hour, used);
      if (match) {
        used.add(match.name);
        picked.push({ ...match, slotHour: hour });
      }
    }
  }
  return picked;
}

function preload(url) {
  if (preloadCache.has(url)) return preloadCache.get(url);
  const image = new Image();
  image.src = url;
  preloadCache.set(url, image);
  return image;
}

function preloadAround(center) {
  if (!visible.length) return;
  if (visible.length <= 80) {
    for (const image of visible) preload(image.url);
    return;
  }
  const from = Math.max(0, center - 12);
  const to = Math.min(visible.length - 1, center + 12);
  for (let i = from; i <= to; i += 1) preload(visible[i].url);
}

function paintFrame(image) {
  frame.hidden = false;
  empty.hidden = true;
  frame.src = image.url;
  frame.alt = `${image.date} ${image.time}`;
  frameTime.textContent = labelFor(image);
  frameName.textContent = image.name;
  scrubber.value = String(index);
  scrubPos.textContent = `${index + 1} / ${visible.length}`;
}

function showIndex(next) {
  if (!visible.length) return;
  index = Math.max(0, Math.min(visible.length - 1, next));
  const image = visible[index];
  currentName = image.name;
  followLatest = index === visible.length - 1;
  preloadAround(index);

  const token = ++showToken;
  const cached = preload(image.url);
  if (cached.complete) {
    paintFrame(image);
    return;
  }
  cached.onload = () => {
    if (token !== showToken) return;
    paintFrame(image);
  };
  paintFrame(image);
}

function renderEmpty(message) {
  visible = [];
  index = 0;
  frame.hidden = true;
  frame.removeAttribute("src");
  empty.hidden = false;
  empty.textContent = message || "この条件に合う画像はありません。";
  frameTime.textContent = "-";
  frameName.textContent = "-";
  scrubber.disabled = true;
  scrubber.min = "0";
  scrubber.max = "0";
  scrubber.value = "0";
  scrubStart.textContent = "-";
  scrubEnd.textContent = "-";
  scrubPos.textContent = "0 / 0";
}

function render() {
  visible = filteredImages();
  resultCount.textContent = `${visible.length}枚`;

  if (!visible.length) {
    renderEmpty();
    return;
  }

  scrubber.disabled = visible.length < 2;
  scrubber.min = "0";
  scrubber.max = String(visible.length - 1);
  scrubStart.textContent = `${visible[0].date} ${visible[0].time}`;
  scrubEnd.textContent = `${visible[visible.length - 1].date} ${visible[visible.length - 1].time}`;

  const found = visible.findIndex((image) => image.name === currentName);
  if (followLatest || found < 0) showIndex(visible.length - 1);
  else showIndex(found);
}

async function listPrefixes(prefix) {
  const prefixes = [];
  let marker = "";
  do {
    const url = new URL(`${FILE_HOST}/api/lists`);
    url.searchParams.set("prefix", prefix);
    if (marker) url.searchParams.set("marker", marker);
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`一覧を取得できませんでした (${response.status})`);
    const payload = await response.json();
    for (const item of payload.CommonPrefixes || []) prefixes.push(item.Prefix);
    marker = payload.IsTruncated ? payload.NextMarker || payload.NextContinuationToken || "" : "";
    if (payload.IsTruncated && !marker) break;
  } while (marker);
  return prefixes;
}

function lastSegment(prefix) {
  return prefix.replace(/\/$/, "").split("/").pop();
}

async function discoverArchiveRange() {
  const years = (await listPrefixes(ARCHIVE_PREFIX)).map(lastSegment).sort();
  if (!years.length) throw new Error("保存されている画像がありません。");

  const firstYear = years[0];
  const lastYear = years[years.length - 1];
  const firstMonths = (await listPrefixes(`${ARCHIVE_PREFIX}${firstYear}/`)).map(lastSegment).sort();
  const lastMonths = lastYear === firstYear
    ? firstMonths
    : (await listPrefixes(`${ARCHIVE_PREFIX}${lastYear}/`)).map(lastSegment).sort();
  const firstMonth = firstMonths[0];
  const lastMonth = lastMonths[lastMonths.length - 1];
  const firstDays = (await listPrefixes(`${ARCHIVE_PREFIX}${firstYear}/${firstMonth}/`)).map(lastSegment).sort();
  const lastDays = (await listPrefixes(`${ARCHIVE_PREFIX}${lastYear}/${lastMonth}/`)).map(lastSegment).sort();

  return {
    start: `${firstYear}-${firstMonth}-${firstDays[0]}`,
    end: `${lastYear}-${lastMonth}-${lastDays[lastDays.length - 1]}`,
  };
}

async function loadDay(date) {
  if (dayCache.has(date)) return dayCache.get(date);
  const [year, month, day] = date.split("-");
  const prefixes = await listPrefixes(`${ARCHIVE_PREFIX}${year}/${month}/${day}/`);
  const dayImages = prefixes.map((prefix) => {
    const slot = lastSegment(prefix);
    const [hour, minute] = slot.split("-");
    return {
      name: `${date} ${hour}:${minute}`,
      date,
      time: `${hour}:${minute}`,
      capturedAt: `${date}T${hour}:${minute}:00+09:00`,
      url: `${FILE_HOST}/${prefix}042_kawamata.jpg`,
    };
  }).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  dayCache.set(date, dayImages);
  return dayImages;
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const current = next;
      next += 1;
      results[current] = await worker(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function loadRange(start, end) {
  const days = eachDate(start, end);
  const groups = await mapPool(days, 6, (date) => loadDay(date));
  return groups.flat();
}

async function refreshImages() {
  if (!startInput.value || !endInput.value) return;
  const token = ++loadToken;
  resultCount.textContent = "読み込み中...";
  try {
    const previousArchiveEnd = archiveEnd;
    const previousStart = startInput.value;
    const previousEnd = endInput.value;
    if (archiveEnd) dayCache.delete(archiveEnd);
    const loaded = await loadRange(startInput.value, endInput.value);
    if (token !== loadToken) return;
    images = loaded;
    const range = await discoverArchiveRange();
    if (token !== loadToken) return;
    archiveStart = range.start;
    archiveEnd = range.end;
    startInput.min = archiveStart;
    endInput.min = archiveStart;
    startInput.max = archiveEnd;
    endInput.max = archiveEnd;
    if (selectedRange && previousArchiveEnd && previousEnd === previousArchiveEnd) {
      applySelectedRange();
    } else if (previousArchiveEnd && previousEnd === previousArchiveEnd && previousEnd < archiveEnd) {
      endInput.value = archiveEnd;
    }
    if (startInput.value !== previousStart || endInput.value !== previousEnd) {
      dayCache.delete(archiveEnd);
      images = await loadRange(startInput.value, endInput.value);
      if (token !== loadToken) return;
    }
    render();
  } catch (error) {
    if (token !== loadToken) return;
    resultCount.textContent = "0枚";
    renderEmpty(error.message || "画像を読み込めませんでした。");
  }
}

async function loadImages() {
  resultCount.textContent = "読み込み中...";
  try {
    const range = await discoverArchiveRange();
    archiveStart = range.start;
    archiveEnd = range.end;
    startInput.min = archiveStart;
    endInput.min = archiveStart;
    startInput.max = archiveEnd;
    endInput.max = archiveEnd;
    if (!startInput.value || !endInput.value) applySelectedRange();
    else syncRangeButtons();
    await refreshImages();
  } catch (error) {
    resultCount.textContent = "0枚";
    renderEmpty(error.message || "画像を読み込めませんでした。");
  }
}

function step(delta) {
  if (visible.length < 2) return;
  showIndex(index + delta);
}

hourButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const hour = Number(button.dataset.hour);
    if (selectedHours.has(hour)) selectedHours.delete(hour);
    else selectedHours.add(hour);
    button.classList.toggle("active", selectedHours.has(hour));
    currentName = "";
    followLatest = true;
    render();
  });
});

rangeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    selectedRange = button.dataset.range;
    applySelectedRange();
    currentName = "";
    followLatest = true;
    refreshImages();
  });
});

startInput.addEventListener("change", () => {
  if (startInput.value && endInput.value && startInput.value > endInput.value) {
    endInput.value = startInput.value;
  }
  selectedRange = "";
  syncRangeButtons();
  currentName = "";
  followLatest = true;
  refreshImages();
});

endInput.addEventListener("change", () => {
  if (startInput.value && endInput.value && endInput.value < startInput.value) {
    startInput.value = endInput.value;
  }
  selectedRange = "";
  syncRangeButtons();
  currentName = "";
  followLatest = true;
  refreshImages();
});

scrubber.addEventListener("input", () => {
  showIndex(Number(scrubber.value));
});

player.addEventListener("wheel", (event) => {
  if (visible.length < 2) return;
  event.preventDefault();
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  wheelAccum += delta;
  if (Math.abs(wheelAccum) < 28) return;
  step(wheelAccum > 0 ? 1 : -1);
  wheelAccum = 0;
}, { passive: false });

window.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    step(-1);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    step(1);
  }
});

loadImages();
setInterval(refreshImages, 5 * 60 * 1000);
