const repo = require("../infrastructure/repository");
const { fail } = require("../domain/policy");

const NOEL_KEY = "features.noel.enabled";
const DEFAULT_NOEL_ENABLED = true;

function noelDTO(row) {
  return {
    enabled: row ? row.value === true : DEFAULT_NOEL_ENABLED,
    revision: row?.revision ?? 0,
    updatedBy: row?.updatedBy || null,
    updatedAt: row?.updatedAt || null,
  };
}

async function getFeatures(tx) {
  return { noel: noelDTO(await repo.getAppSetting(tx, NOEL_KEY)) };
}

async function publicConfig(config, tx) {
  const row = await repo.getAppSetting(tx, NOEL_KEY);
  return {
    features: {
      gifts: config.features?.gifts === true,
      noel: row ? row.value === true : DEFAULT_NOEL_ENABLED,
    },
  };
}

async function updateNoel(actor, input, tx) {
  const current = noelDTO(await repo.getAppSetting(tx, NOEL_KEY));
  if (current.revision !== input.version)
    fail(
      409,
      "VERSION_CONFLICT",
      "Cấu hình hiệu ứng Noel đã thay đổi; tải lại trước khi sửa",
    );
  if (current.enabled === input.enabled) return { noel: current };
  const saved = await repo.saveAppSetting(tx, {
    key: NOEL_KEY,
    value: input.enabled,
    revision: current.revision + 1,
    updatedBy: actor.name || actor.username || actor.id,
  });
  return { noel: noelDTO(saved) };
}

module.exports = {
  NOEL_KEY,
  DEFAULT_NOEL_ENABLED,
  getFeatures,
  publicConfig,
  updateNoel,
};
