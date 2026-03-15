import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupTestDb } from "../db/test-helpers";

const originalEnv = { ...process.env };

describe.sequential("envSettings overrides", () => {
  beforeEach(async () => {
    vi.resetModules();
    process.env = {
      ...originalEnv,
      NODE_ENV: "test",
      MODEL: "test-model",
      LLM_API_KEY: "sk-env-default",
    };

    await setupTestDb();
  });

  afterEach(async () => {
    process.env = { ...originalEnv };
    vi.clearAllMocks();
  });

  it("applies stored llmApiKey override to process env", async () => {
    const settingsRepo = await import("../repositories/settings");
    const { applyStoredEnvOverrides } = await import("./envSettings");

    await settingsRepo.setSetting("llmApiKey", "sk-db-override");

    await applyStoredEnvOverrides();

    expect(await settingsRepo.getSetting("llmApiKey")).toBe("sk-db-override");
    expect(process.env.LLM_API_KEY).toBe("sk-db-override");
  });

  it("restores default env value when override is explicitly cleared", async () => {
    const settingsRepo = await import("../repositories/settings");
    const { applyStoredEnvOverrides } = await import("./envSettings");

    await settingsRepo.setSetting("llmApiKey", "");

    await applyStoredEnvOverrides();

    expect(process.env.LLM_API_KEY).toBe("sk-env-default");
  });
});
