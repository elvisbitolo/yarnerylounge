import test from "node:test";
import assert from "node:assert/strict";
import { googleCalendarUrl, toGoogleStamp } from "../../ics-core.js";

test("toGoogleStamp: renders Google's UTC basic format", () => {
  assert.equal(toGoogleStamp("2026-12-06T10:00:00.000Z"), "20261206T100000Z");
  assert.equal(toGoogleStamp("nope"), "");
});

test("googleCalendarUrl: builds a TEMPLATE link with dates and details", () => {
  const url = new URL(
    googleCalendarUrl({
      title: "Happy Hour",
      description: "Stitch and chat",
      startTime: "2026-12-06T10:00:00.000Z",
      endTime: "2026-12-06T11:00:00.000Z",
      location: "Yarnery Lounge",
      url: "https://example.test/rooms/happy-hour",
    })
  );
  assert.equal(url.origin + url.pathname, "https://calendar.google.com/calendar/render");
  assert.equal(url.searchParams.get("action"), "TEMPLATE");
  assert.equal(url.searchParams.get("text"), "Happy Hour");
  assert.equal(url.searchParams.get("dates"), "20261206T100000Z/20261206T110000Z");
  assert.equal(url.searchParams.get("location"), "Yarnery Lounge");
  assert.match(url.searchParams.get("details"), /Stitch and chat/);
  assert.match(url.searchParams.get("details"), /example\.test\/rooms\/happy-hour/);
});

test("googleCalendarUrl: returns empty without a valid start", () => {
  assert.equal(googleCalendarUrl({ title: "x", startTime: "nope" }), "");
});
