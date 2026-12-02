import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'

test('Generate publishes only a verified browser-worker candidate', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await page.goto('/')
  await page.getByLabel('Design width').fill('60')
  await page.getByLabel('Seed mode').selectOption('fixed')
  await page.getByLabel('Fixed seed').fill('browser-e2e-reproducible-seed')
  await page.getByRole('button', { name: 'Configure progression' }).click()
  await page.getByLabel('Required objective count').fill('1')
  await page.getByRole('button', { name: 'Generate', exact: true }).click()

  await expect(page.getByRole('status')).toContainText('Generation complete', {
    timeout: 60_000,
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
  const candidateId = completedDesign?.replace('Rendered maze: ', '')
  await expect(
    page.locator('dl[aria-label="Achieved structural metrics"]'),
  ).toBeVisible()
  if (!candidateId) throw new Error('Expected selected candidate identity')
  await expect(
    page
      .locator('dl[aria-label="Achieved structural metrics"] dd')
      .filter({ hasText: candidateId }),
  ).toBeVisible()

  await expect(page.getByLabel('Completion route')).toBeEnabled()
  await page.getByLabel('Completion route').check()
  await expect(
    page.locator('[aria-label="Verified completion route"]'),
  ).toHaveCount(1)
  await expect(
    page.locator('[aria-label="Verified completion route"] polyline'),
  ).not.toHaveCount(0)
  await expect(page.getByLabel('Difficulty candidates')).toBeEnabled()
  await page.getByLabel('Difficulty candidates').check()
  await expect(
    page.locator('[aria-label="Difficulty candidate overlay"]'),
  ).toHaveCount(1)
  await expect(
    page.locator('[aria-label="Difficulty candidate overlay"] line'),
  ).not.toHaveCount(0)

  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Generation complete', {
    timeout: 60_000,
  })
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

test('application shell has no automated WCAG AA violations', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === 'firefox',
    'Axe causes a reproducible Firefox page crash after analysis.',
  )
  test.setTimeout(120_000)
  await page.goto('/')
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(result.violations).toEqual([])

  await page.getByLabel('Design width').fill('60')
  await page.getByLabel('Minimum topology nodes').fill('16')
  await page.getByRole('button', { name: 'Configure progression' }).click()

  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.getByText(/^Rendered maze:/)).toBeVisible({
    timeout: 60_000,
  })
  await page.getByLabel('Completion route').check()
  await page.getByLabel('Difficulty candidates').check()
  await page.getByLabel('Grid').check()
  await page.getByLabel('Scale').check()
  await page.getByLabel('Dimensions').check()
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
  expect(colors.minor).toBe('#475569')
  expect(colors.major).toBe('#0f172a')
  await expect(minor).toHaveAttribute('stroke-width', '1.5')
  await expect(major).toHaveAttribute('stroke-width', '2')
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
  expect(zoomedSpacing).toBe(initialSpacing)
  await expect(minor).toHaveAttribute('stroke-width', '1.5')
  await expect(major).toHaveAttribute('stroke-width', '2')
})

test('static embedded-width layout remains usable', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 800 })
  await page.goto('/')
  await expect(page.getByLabel('Maze configuration')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Generate', exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.getByText(/^Rendered maze:/)).toBeVisible({
    timeout: 30_000,
  })
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  )
  expect(overflow).toBe(false)
})

test('F-43 exports independent SVG and decoded PNG with physical fidelity', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.getByText(/^Rendered maze:/)).toBeVisible({
    timeout: 30_000,
  })
  await page.getByLabel('Grid').check()
  await page.getByLabel('Scale').check()
  await page.getByLabel('Dimensions').check()

  const viewport = page.getByRole('img', { name: 'Read-only maze viewport' })
  const viewportViewBox = await viewport.getAttribute('viewBox')
  if (!viewportViewBox) throw new Error('Expected viewport physical bounds')
  const [, , viewportWidth, viewportHeight] = viewportViewBox
    .split(' ')
    .map(Number)
  const wall = await viewport
    .locator('line[data-testid^="wall-"]')
    .first()
    .evaluate((element) => ({
      x1: Number(element.getAttribute('x1')),
      x2: Number(element.getAttribute('x2')),
      y1: Number(element.getAttribute('y1')),
      y2: Number(element.getAttribute('y2')),
    }))

  const svgDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export SVG' }).click()
  const svgDownload = await svgDownloadPromise
  const svgPath = await svgDownload.path()
  if (!svgPath) throw new Error('Expected the SVG export to be downloaded')
  const svg = await readFile(svgPath, 'utf8')
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1]
  if (!viewBox) throw new Error('Expected physical SVG bounds')
  const [left, top, physicalWidth, physicalHeight] = viewBox
    .split(' ')
    .map(Number)
  const padding = Math.max(viewportWidth, viewportHeight) * 0.05
  expect(left).toBeCloseTo(-padding, 5)
  expect(top).toBeCloseTo(-padding, 5)
  expect(physicalWidth).toBeCloseTo(viewportWidth + padding * 2, 5)
  expect(physicalHeight).toBeCloseTo(viewportHeight + padding * 2, 5)
  expect(svg).toContain('style="background:#ffffff"')
  expect(svg).toContain('fill="#ffffff"')
  expect(svg).toContain('stroke="#475569"')
  expect(svg).toContain('stroke="#0f172a"')
  expect(svg).toContain('x1="0.5"')
  expect(svg).toContain('x1="5"')
  expect(svg).toContain('stroke="#171a21"')
  expect(svg).toContain('>1 m</text>')
  expect(svg).toContain('<text')

  await page.getByRole('button', { name: 'Zoom in' }).click()
  await page.getByRole('button', { name: 'Pan right' }).click()
  const zoomedSvgDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export SVG' }).click()
  const zoomedSvgDownload = await zoomedSvgDownloadPromise
  const zoomedSvgPath = await zoomedSvgDownload.path()
  if (!zoomedSvgPath) throw new Error('Expected the second SVG export')
  expect(await readFile(zoomedSvgPath, 'utf8')).toBe(svg)

  const pngDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PNG' }).click()
  const pngDownload = await pngDownloadPromise
  const pngPath = await pngDownload.path()
  if (!pngPath) throw new Error('Expected the PNG export to be downloaded')
  const pngBase64 = (await readFile(pngPath)).toString('base64')
  const decoded = await page.evaluate(
    async ({ base64, line, left, top }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${base64}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('PNG decode canvas is unavailable')
      context.drawImage(image, 0, 0)
      const background = [...context.getImageData(0, 0, 1, 1).data]
      const physicalX = (line.x1 + line.x2) / 2
      const physicalY = (line.y1 + line.y2) / 2
      const wallPixel = [
        Math.round((physicalX - left) * 50),
        Math.round((physicalY - top) * 50),
      ]
      const wall = [
        ...context.getImageData(wallPixel[0], wallPixel[1], 1, 1).data,
      ]
      return { width: image.width, height: image.height, background, wall }
    },
    { base64: pngBase64, line: wall, left, top },
  )
  expect(decoded.width).toBe(Math.round(physicalWidth * 50))
  expect(decoded.height).toBe(Math.round(physicalHeight * 50))
  expect(decoded.background).toEqual([255, 255, 255, 255])
  expect(decoded.wall.slice(0, 3)).toEqual([23, 26, 33])

  await page.getByLabel('PNG resolution').selectOption('25')
  const reducedPngDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PNG' }).click()
  const reducedPngDownload = await reducedPngDownloadPromise
  const reducedPngPath = await reducedPngDownload.path()
  if (!reducedPngPath) throw new Error('Expected the configurable PNG export')
  const reducedPngBase64 = (await readFile(reducedPngPath)).toString('base64')
  const reducedDimensions = await page.evaluate(async (base64) => {
    const image = new Image()
    image.src = `data:image/png;base64,${base64}`
    await image.decode()
    return { width: image.width, height: image.height }
  }, reducedPngBase64)
  expect(reducedDimensions).toEqual({
    width: Math.round(physicalWidth * 25),
    height: Math.round(physicalHeight * 25),
  })
})
