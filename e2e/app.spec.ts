import { test, expect } from '@playwright/test';

test.describe('InnoDB B+ Tree Visualizer E2E', () => {
  test('1. loads SVG without foreignObject and switches tabs via role="tab"', async ({ page }) => {
    await page.goto('/');

    const svg = page.locator('svg[role="img"]').first();
    await expect(svg).toBeVisible();
    await expect(page.locator('foreignObject')).toHaveCount(0);

    const clusteredTab = page.getByRole('tab', { name: '聚簇索引 (PK)' });
    const secondaryTab = page.getByRole('tab', { name: '非聚簇索引 (Age)' });
    const ddlTab = page.getByRole('tab', { name: 'DDL & Index' });

    await expect(clusteredTab).toHaveAttribute('aria-selected', 'true');

    await secondaryTab.click();
    await expect(secondaryTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('svg[role="img"]').first()).toBeVisible();
    await expect(page.locator('foreignObject')).toHaveCount(0);

    await ddlTab.click();
    await expect(ddlTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('CREATE TABLE users')).toBeVisible();
    await expect(page.getByRole('button', { name: '一键复制 SQL' })).toBeVisible();
  });

  test('2. inserts and deletes rows to trigger split/mutation badge, then Undo/Redo', async ({ page }) => {
    await page.goto('/');

    const dataRows = page.locator('table tbody tr');
    await expect(dataRows).toHaveCount(3);

    // Insert 4th row to trigger split on order 4 leaf (max 3 keys)
    await page.getByLabel('ID', { exact: true }).fill('20');
    await page.getByLabel('Name', { exact: true }).fill('Dave');
    await page.getByLabel('Age', { exact: true }).fill('28');
    await page.getByRole('button', { name: /插入数据/ }).click();

    await expect(dataRows).toHaveCount(4);
    await expect(page.getByTestId('mutation-summary')).toContainText('分裂');

    // Delete the newly inserted row
    await page.getByRole('button', { name: '删除 ID 为 20 的记录' }).click();
    await expect(dataRows).toHaveCount(3);
    await expect(page.getByTestId('mutation-summary')).toContainText('删除');

    // Undo restores row 20
    await page.getByRole('button', { name: '撤销' }).click();
    await expect(dataRows).toHaveCount(4);

    // Redo removes row 20 again
    await page.getByRole('button', { name: '重做' }).click();
    await expect(dataRows).toHaveCount(3);
  });

  test('3. applies preset scenario and updates stats across Order 3 / 4 / 5', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('button', { name: '相同 Age 触发二级索引分裂' }).click();
    await expect(page.getByRole('tab', { name: '非聚簇索引 (Age)' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('table tbody tr')).toHaveCount(12);

    const pagesStat = page.locator('span').filter({ hasText: /^Pages\s+\d+$/ }).first();
    const orderGroup = page.getByRole('group', { name: 'B+树阶数' });

    await orderGroup.getByRole('button', { name: '3' }).click();
    await expect(orderGroup.getByRole('button', { name: '3' })).toHaveAttribute('aria-pressed', 'true');
    const order3PagesText = await pagesStat.textContent();

    await orderGroup.getByRole('button', { name: '5' }).click();
    await expect(orderGroup.getByRole('button', { name: '5' })).toHaveAttribute('aria-pressed', 'true');
    const order5PagesText = await pagesStat.textContent();

    expect(order3PagesText).toMatch(/^Pages\s+\d+$/);
    expect(order5PagesText).toMatch(/^Pages\s+\d+$/);
    expect(order3PagesText).not.toEqual(order5PagesText);
  });

  test('4. dragging on a leaf node pans canvas without opening AI drawer or Settings modal', async ({ page }) => {
    await page.goto('/');

    const leaf = page.locator('[data-node-type="leaf"]').first();
    await expect(leaf).toBeVisible();

    const box = await leaf.boundingBox();
    expect(box).not.toBeNull();
    const startX = box!.x + box!.width / 2;
    const startY = box!.y + box!.height / 2;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 90, startY + 45, { steps: 10 });
    await page.mouse.up();

    // Ensure neither AI drawer nor Settings modal opened
    await expect(page.getByRole('button', { name: '切换 AI 助教面板' })).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('aside[aria-label="AI 助教面板"]')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('5. runs secondary lookup (age = 25), steps forward, and enables split view', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('button', { name: '相同 Age 触发二级索引分裂' }).click();
    await expect(page.getByRole('tab', { name: /非聚簇索引/ })).toHaveAttribute('aria-selected', 'true');

    await page.getByLabel('Age 查询键').fill('25');
    await page.getByRole('button', { name: '回表查询' }).click();

    await expect(page.getByTestId('covering-index-badge')).toBeVisible();

    await page.getByRole('button', { name: '双树分屏对比' }).click();
    await expect(page.locator('[data-testid="split-tree-view"] svg[role="img"]')).toHaveCount(2);

    await page.getByRole('button', { name: '下一步' }).click();
    await expect(page.getByTestId('active-trace-step')).toBeVisible();
    expect(await page.locator('[data-active="true"]').count()).toBeGreaterThanOrEqual(1);
    expect(await page.locator('[data-highlighted="true"]').count()).toBeGreaterThanOrEqual(1);
  });

  test('6. toggles dark mode and validates/persists AI settings across reload', async ({ page }) => {
    await page.goto('/');

    const html = page.locator('html');
    await expect(html).not.toHaveClass(/\bdark\b/);

    await page.getByRole('button', { name: '切换暗色模式' }).click();
    await expect(html).toHaveClass(/\bdark\b/);

    await page.getByRole('button', { name: 'AI 设置' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    // Empty model validation
    const modelInput = page.getByLabel('模型名称');
    await modelInput.fill('   ');
    await page.getByRole('button', { name: /保存并在本地缓存/ }).click();
    await expect(dialog.getByRole('alert')).toContainText('模型名称不能为空');

    // Valid save persists in localStorage across reload
    await modelInput.fill('gemini-2.5-flash');
    await page.getByLabel(/API Key/i).fill('test-e2e-key-123');
    await page.getByRole('button', { name: /保存并在本地缓存/ }).click();
    await expect(dialog).toHaveCount(0);

    const saved = await page.evaluate(() => localStorage.getItem('innodb_viz_ai_config'));
    expect(saved).toContain('test-e2e-key-123');

    await page.reload();
    await expect(html).toHaveClass(/\bdark\b/);
    await page.getByRole('button', { name: 'AI 设置' }).click();
    await expect(page.getByLabel(/API Key/i)).toHaveValue('test-e2e-key-123');
  });
});
