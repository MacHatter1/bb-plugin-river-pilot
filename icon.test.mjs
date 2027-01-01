import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import { createElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

test("the compiled bb plugin uses the app artwork only for the River Pilot agent", async () => {
  globalThis.__bbPluginRuntime = { jsxRuntime };
  const app = await loadPluginApp(() => import("./dist/app.js"), {
    pluginId: "river-pilot",
  });
  assert.equal(app.providerIcons.length, 1);
  const [entry] = app.providerIcons;
  assert.equal(entry.providerKind, "agent");
  assert.equal(entry.providerId, "acp-river-pilot");
  const png = readFileSync(new URL("./pilot.png", import.meta.url));
  assert.equal(png.readUInt32BE(16), 128);
  assert.equal(png.readUInt32BE(20), 128);
  for (const model of [
    undefined,
    "",
    "river/moonshotai/Kimi-K3.1-Pro",
    "river/deepseek-ai/DeepSeek-V4.1-Flash-1214",
  ]) {
    const html = renderToStaticMarkup(
      createElement(entry.icon, { className: "size-4", model }),
    );
    assert.match(html, /<img class="size-4"/);
    assert.ok(
      html.includes(
        'src="data:image/png;base64,' + png.toString("base64") + '"',
      ),
    );
  }
});
