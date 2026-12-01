import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('Generate publishes only a verified browser-worker candidate', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Design width').fill('60')
  await page.getByLabel('Seed mode').selectOption('fixed')
  await page.getByLabel('Fixed seed').fill('browser-e2e-reproducible-seed')
  await page.getByRole('button', { name: 'Generate', exact: true }).click()

  await expect(page.getByRole('status')).toContainText('Generation complete', {
    timeout: 30_000,
  })
  const renderedMaze = page.getByText(/^Rendered maze: candidate-/)
  await expect(renderedMaze).toBeVisible()
  const viewport = page.getByRole('img', { name: 'Read-only maze viewport' })
  const viewBox = await viewport.getAttribute('viewBox')
  if (!viewBox) throw new Error('Expected physical viewport bounds')
  const depth = Number(viewBox.split(' ')[3])
  const northWall = viewport
    .locator('line[data-testid^="wall-"][y1="0.5"][y2="0.5"]')
    .first()
  const southWall = viewport
    .locator(
      `line[data-testid^="wall-"][y1="${depth - 0.5}"][y2="${depth - 0.5}"]`,
    )
    .first()
  await expect(northWall).toHaveAttribute('stroke-width', '1')
  await expect(northWall).toHaveAttribute('stroke-linecap', 'square')
  await expect(southWall).toHaveAttribute('stroke-width', '1')
  const completedDesign = await renderedMaze.textContent()

  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Generation complete', {
    timeout: 30_000,
  })
  await expect(renderedMaze).toHaveText(completedDesign ?? '')

  await page.getByLabel('Geometry mode').selectOption('mixed')
  await page.getByRole('button', { name: 'Generate', exact: true }).click()

  await expect(page.getByRole('status')).toContainText(
    'mixed geometry generator is not implemented',
  )
  await expect(renderedMaze).toHaveText(completedDesign ?? '')
})

test('large generation remains responsive and can be cancelled', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Design width').fill('160')
  await page.getByLabel('Design depth').fill('80')
  await page.getByLabel('Minimum topology nodes').fill('400')
  await page.getByRole('button', { name: 'Configure progression' }).click()
  await page
    .getByLabel('Generation strategy')
    .selectOption('optimize-preferences')
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.getByRole('status')).toContainText(
    'Generation in progress',
    { timeout: 10_000 },
  )
  await page.getByLabel('Design width').fill('159', { timeout: 2_000 })
  await page.getByRole('button', { name: 'Cancel' }).click({ timeout: 2_000 })
  await expect(page.getByRole('status')).toContainText('Generation cancelled', {
    timeout: 2_000,
  })
})

test('viewport and configuration have no automated WCAG AA violations', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Configure progression' }).click()
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.getByText(/^Rendered maze:/)).toBeVisible({
    timeout: 30_000,
  })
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

test('grid contrast, distinction, density, and screen-space strokes survive zoom', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.getByText(/^Rendered maze:/)).toBeVisible({
    timeout: 30_000,
  })
  await page.getByLabel('Grid').check()

  const minorPattern = page.getByTestId('grid-minor-pattern')
  const majorPattern = page.getByTestId('grid-major-pattern')
  const minor = page.getByTestId('grid-minor')
  const major = page.getByTestId('grid-major')
  const initialSpacing = Number(await minorPattern.getAttribute('width'))
  const colors = await page
    .locator('.viewport-empty')
    .evaluate((container) => ({
      background: getComputedStyle(container).backgroundColor,
      minor: document
        .querySelector('[data-testid="grid-minor"]')
        ?.getAttribute('stroke'),
      major: document
        .querySelector('[data-testid="grid-major"]')
        ?.getAttribute('stroke'),
    }))
  expect(colors.background).toBe('rgb(255, 255, 255)')
  expect(colors.minor).toBe('#666666')
  expect(colors.major).toBe('#3f4652')
  await expect(minor).toHaveAttribute('stroke-width', '1')
  await expect(major).toHaveAttribute('stroke-width', '1.5')
  await expect(minor).toHaveAttribute('vector-effect', 'non-scaling-stroke')
  await expect(major).toHaveAttribute('vector-effect', 'non-scaling-stroke')
  await expect(majorPattern).toHaveAttribute(
    'width',
    String(initialSpacing * 5),
  )

  for (let index = 0; index < 8; index += 1) {
    await page.getByRole('button', { name: 'Zoom in' }).click()
  }
  const zoomedSpacing = Number(await minorPattern.getAttribute('width'))
  expect(zoomedSpacing).toBeLessThan(initialSpacing)
  await expect(minor).toHaveAttribute('stroke-width', '1')
  await expect(major).toHaveAttribute('stroke-width', '1.5')
})
