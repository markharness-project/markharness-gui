import { makeProject } from '../test/helpers.mjs';
import { launch, stopGuis } from '../test/gui.mjs';
import { test, expect, uidOf } from './helpers.mjs';

test.afterEach(stopGuis);

test('opens-current-directory: 今いるディレクトリのプロジェクトを開く', async ({ page }) => {
  const dir = makeProject();
  const g = launch(['--port', '0', '--no-open'], { cwd: dir });
  await page.goto(await g.url);
  await expect(page.getByTestId('project')).toHaveText(dir);
  await expect(page.locator(`[data-card="${uidOf(dir, 'login')}"]`)).toBeVisible();
});
