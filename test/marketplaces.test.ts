import { expect, test } from "vitest";
import { buildUserPrompt } from "@/lib/marketplaces";

test("the Etsy prompt requests 13 tags of at most 20 characters each", () => {
  expect(buildUserPrompt("etsy", {})).toContain("13 tags of up to 20 chars each");
});
