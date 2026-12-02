import { test } from "node:test"
import assert from "node:assert/strict"
import {
  BUSINESS_TIMEZONE,
  formatBusinessDateTime,
  formatCustomerDateTime,
  parseBusinessDateTime,
  parseDateTimeInZone,
  resolveCustomerTimezone,
} from "../lib/timezone"

// Run via `npm test`, which executes this file under TZ=UTC and TZ=Africa/Lagos.
// Neither is Central time, so a result that only works when the process happens
// to be in Dallas time cannot pass. Note that TZ=Africa/Lagos is also one of the
// customer zones below: that run checks that the server's own zone never leaks
// into a Dallas-only or New York customer's output.

test("process is running in the requested non-Central timezone", () => {
  const requested = process.env.TZ
  assert.ok(requested, "TZ is not set; run the tests with `npm test`")
  assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, requested)
  assert.notEqual(Intl.DateTimeFormat().resolvedOptions().timeZone, BUSINESS_TIMEZONE)
})

test("business timezone is Dallas", () => {
  assert.equal(BUSINESS_TIMEZONE, "America/Chicago")
})

// ---------------------------------------------------------------------------
// Customer zone resolution: empty or invalid falls back to Dallas, never to the server.
// ---------------------------------------------------------------------------

test("valid customer zones are kept", () => {
  assert.equal(resolveCustomerTimezone("Africa/Lagos"), "Africa/Lagos")
  assert.equal(resolveCustomerTimezone("America/New_York"), "America/New_York")
})

test("empty, missing or invalid customer zones fall back to Dallas, not the server's zone", () => {
  for (const bad of ["", "   ", null, undefined, "Not/AZone", "CST6CDT; DROP TABLE", 42]) {
    assert.equal(resolveCustomerTimezone(bad), BUSINESS_TIMEZONE, `input ${JSON.stringify(bad)}`)
  }
})

// ---------------------------------------------------------------------------
// Dallas customers (or no customer zone): one time, Dallas.
// ---------------------------------------------------------------------------

const dallasCases = [
  {
    name: "12:30 AM Central (winter, CST)",
    input: "2026-12-05T00:30",
    utc: "2026-12-05T06:30:00.000Z",
    display: "Sat, Dec 5, 2026 12:30 AM CST",
  },
  {
    name: "11:30 PM Central (winter, CST): UTC is already the next day",
    input: "2026-12-05T23:30",
    utc: "2026-12-06T05:30:00.000Z",
    display: "Sat, Dec 5, 2026 11:30 PM CST",
  },
  {
    name: "summer evening (CDT): UTC is already the next day",
    input: "2026-07-04T20:30",
    utc: "2026-07-05T01:30:00.000Z",
    display: "Sat, Jul 4, 2026 8:30 PM CDT",
  },
]

for (const c of dallasCases) {
  test(`Dallas customer, ${c.name}: parses to the right instant`, () => {
    assert.equal(parseBusinessDateTime(c.input)?.toISOString(), c.utc)
    assert.equal(parseDateTimeInZone(c.input, "America/Chicago")?.toISOString(), c.utc)
  })

  test(`Dallas customer, ${c.name}: admin and customer both see one Dallas time`, () => {
    assert.equal(formatBusinessDateTime(new Date(c.utc)), c.display)
    assert.equal(formatCustomerDateTime(new Date(c.utc), "America/Chicago"), c.display)
  })

  test(`${c.name}: bookings with no stored customer zone show Dallas time`, () => {
    assert.equal(formatCustomerDateTime(new Date(c.utc), null), c.display)
    assert.equal(formatCustomerDateTime(c.utc, undefined), c.display) // serialized value
  })
}

// ---------------------------------------------------------------------------
// Customers elsewhere booking a Dallas pickup. `input` is what the customer types
// into datetime-local in their own zone; `admin` is the admin view/alert;
// `customer` is the customer emails, dashboard and tracking page.
// ---------------------------------------------------------------------------

const remoteCases = [
  // 12:30 AM Dallas, winter
  {
    name: "Lagos customer, 12:30 AM Dallas pickup",
    zone: "Africa/Lagos",
    input: "2026-12-05T07:30",
    utc: "2026-12-05T06:30:00.000Z",
    admin: "Sat, Dec 5, 2026 12:30 AM CST",
    customer: "Sat, Dec 5, 2026 12:30 AM CST (Dallas) / 7:30 AM GMT+1 (your time)",
  },
  {
    name: "New York customer, 12:30 AM Dallas pickup",
    zone: "America/New_York",
    input: "2026-12-05T01:30",
    utc: "2026-12-05T06:30:00.000Z",
    admin: "Sat, Dec 5, 2026 12:30 AM CST",
    customer: "Sat, Dec 5, 2026 12:30 AM CST (Dallas) / 1:30 AM EST (your time)",
  },
  // 11:30 PM Dallas, winter: both customers are already on the next day
  {
    name: "Lagos customer, 11:30 PM Dallas pickup (customer's next day)",
    zone: "Africa/Lagos",
    input: "2026-12-06T06:30",
    utc: "2026-12-06T05:30:00.000Z",
    admin: "Sat, Dec 5, 2026 11:30 PM CST",
    customer: "Sat, Dec 5, 2026 11:30 PM CST (Dallas) / Sun, Dec 6, 6:30 AM GMT+1 (your time)",
  },
  {
    name: "New York customer, 11:30 PM Dallas pickup (customer's next day)",
    zone: "America/New_York",
    input: "2026-12-06T00:30",
    utc: "2026-12-06T05:30:00.000Z",
    admin: "Sat, Dec 5, 2026 11:30 PM CST",
    customer: "Sat, Dec 5, 2026 11:30 PM CST (Dallas) / Sun, Dec 6, 12:30 AM EST (your time)",
  },
  // Afternoon: same day for both
  {
    name: "Lagos customer, 2:30 PM Dallas pickup",
    zone: "Africa/Lagos",
    input: "2026-12-05T21:30",
    utc: "2026-12-05T20:30:00.000Z",
    admin: "Sat, Dec 5, 2026 2:30 PM CST",
    customer: "Sat, Dec 5, 2026 2:30 PM CST (Dallas) / 9:30 PM GMT+1 (your time)",
  },
  // Summer: Dallas and New York on daylight time, Lagos has none
  {
    name: "Lagos customer, summer 8:30 PM Dallas pickup (CDT)",
    zone: "Africa/Lagos",
    input: "2026-07-05T02:30",
    utc: "2026-07-05T01:30:00.000Z",
    admin: "Sat, Jul 4, 2026 8:30 PM CDT",
    customer: "Sat, Jul 4, 2026 8:30 PM CDT (Dallas) / Sun, Jul 5, 2:30 AM GMT+1 (your time)",
  },
  {
    name: "New York customer, summer 8:30 PM Dallas pickup (CDT/EDT)",
    zone: "America/New_York",
    input: "2026-07-04T21:30",
    utc: "2026-07-05T01:30:00.000Z",
    admin: "Sat, Jul 4, 2026 8:30 PM CDT",
    customer: "Sat, Jul 4, 2026 8:30 PM CDT (Dallas) / 9:30 PM EDT (your time)",
  },
]

for (const c of remoteCases) {
  test(`${c.name}: customer's input is read in their zone`, () => {
    assert.equal(parseDateTimeInZone(c.input, c.zone)?.toISOString(), c.utc)
  })

  test(`${c.name}: booking form preview / admin view show Dallas time`, () => {
    const instant = parseDateTimeInZone(c.input, c.zone)
    assert.ok(instant)
    assert.equal(formatBusinessDateTime(instant), c.admin)
  })

  test(`${c.name}: customer sees both Dallas and their own time`, () => {
    assert.equal(formatCustomerDateTime(new Date(c.utc), c.zone), c.customer)
    assert.equal(formatCustomerDateTime(c.utc, c.zone), c.customer) // serialized value
  })
}

test("a different zone name with Dallas's clock time at that instant shows one time", () => {
  // Winnipeg is a separate zone but matches Central time, so a second clock would just repeat it.
  assert.equal(formatCustomerDateTime("2026-12-05T20:30:00.000Z", "America/Winnipeg"), "Sat, Dec 5, 2026 2:30 PM CST")
})

test("an invalid stored customer zone shows Dallas time", () => {
  assert.equal(formatCustomerDateTime("2026-12-05T20:30:00.000Z", "Not/AZone"), "Sat, Dec 5, 2026 2:30 PM CST")
})

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

test("accepts a datetime-local value that includes seconds", () => {
  assert.equal(parseBusinessDateTime("2026-12-05T23:30:15")?.toISOString(), "2026-12-06T05:30:15.000Z")
})

test("rejects malformed or impossible values instead of guessing", () => {
  for (const bad of [
    "",
    "not a date",
    "2026-12-05",
    "2026-12-05 20:30",
    "2026-12-05T20:30Z",
    "2026-12-05T20:30-05:00",
    "2026-02-30T10:00",
    "2026-13-01T10:00",
    "2026-12-05T24:00",
    "2026-12-05T20:60",
  ]) {
    assert.equal(parseDateTimeInZone(bad, "Africa/Lagos"), null, `expected ${JSON.stringify(bad)} to be rejected`)
  }
})
