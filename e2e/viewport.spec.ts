import { expect, test } from '@playwright/test'

test('serves one viewport meta that resizes the layout viewport and covers the safe area', async ({
  page,
}) => {
  await page.goto('/login')

  await expect(page.locator('meta[name="viewport"]')).toHaveCount(1)

  const content = await page.locator('meta[name="viewport"]').getAttribute('content')

  expect(content).toContain('width=device-width')
  expect(content).toContain('initial-scale=1')
  expect(content).toContain('viewport-fit=cover')
  expect(content).toContain('interactive-widget=resizes-content')
})
