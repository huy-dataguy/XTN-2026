const { test } = require("node:test");
const assert = require("node:assert/strict");
const { configuration } = require("../src/infrastructure/config");

const base = {
  DATABASE_URL: "postgresql://user:pass@localhost/xtn_test",
  JWT_SECRET: "fixture-secret-that-is-more-than-32-characters",
};

test("gift feature flag is disabled by default and reads env toggle", () => {
  assert.equal(configuration({ ...base }).features.gifts, false);
  assert.equal(
    configuration({ ...base, FEATURE_GIFTS_ENABLED: "true" }).features.gifts,
    true,
  );
  assert.equal(
    configuration({ ...base, FEATURE_GIFTS_ENABLED: "0" }).features.gifts,
    false,
  );
  assert.throws(
    () => configuration({ ...base, FEATURE_GIFTS_ENABLED: "maybe" }),
    /FEATURE_GIFTS_ENABLED/,
  );
});
