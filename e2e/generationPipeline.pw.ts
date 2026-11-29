import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('Generate publishes only a verified browser-worker candidate', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Design width').fill('60')
  await page.getByRole('button', { name: 'Generate', exact: true }).click()

  await expect(page.getByRole('status')).toContainText('Generation complete', { timeout: 30_000 })
  const renderedMaze = page.getByText(/^Rendered maze: candidate-/)
  await expect(renderedMaze).toBeVisible()
  await expect(page.getByTestId('wall-perimeter-north')).toHaveAttribute('y1', '0.5')
  await expect(page.getByTestId('wall-perimeter-north')).toHaveAttribute('stroke-width', '1')
  await expect(page.getByTestId('wall-perimeter-north')).toHaveAttribute('stroke-linecap', 'square')
  await expect(page.getByTestId('wall-perimeter-south')).toHaveAttribute('y1', '39.5')
  const completedDesign = await renderedMaze.textContent()

  await page.getByLabel('Geometry mode').selectOption('mixed')
  await page.getByRole('button', { name: 'Generate', exact: true }).click()

  await expect(page.getByRole('status')).toContainText('mixed geometry generator is not implemented')
  await expect(renderedMaze).toHaveText(completedDesign ?? '')
})

test('viewport and configuration have no automated WCAG AA violations', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Configure progression' }).click()
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.getByText(/^Rendered maze:/)).toBeVisible({ timeout: 30_000 })
  await page.getByLabel('Completion route').check()
  await page.getByLabel('Difficulty candidates').check()
  await page.getByLabel('Grid').check()
  await page.getByLabel('Scale').check()
  await page.getByLabel('Dimensions').check()
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(result.violations).toEqual([])
})
