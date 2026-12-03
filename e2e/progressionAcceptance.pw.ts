import { expect, test } from '@playwright/test'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

interface SavedProject {
  candidate: {
    metadata: {
      id: string
      verificationProvenance: {
        candidateId: string
        progressionFingerprint: string | null
        anchorMappingFingerprint: string | null
      } | null
    }
    progression: {
      provenance?: {
        anchorMappings: Array<{ kind: string; portalId?: string }>
      }
    } | null
    togglePair: {
      withWall: { verification: { status: string } }
      withoutWall: { verification: { status: string } }
    } | null
    geometry: {
      walls: Array<{ thicknessMeters: number }>
      portals: Array<{
        id: string
        type: string
        position: { x: number; y: number }
      }>
    }
  }
  snapshot: {
    config: { strategy: string; solvabilityMode: string }
    progressionInput: {
      status: string
      configuration?: {
        portals: Array<{ id: string; type: string; dependencies: string[] }>
        objectives: Array<{
          id: string
          required: boolean
          dependencies: string[]
        }>
        orderedRequiredObjectiveIds?: string[]
      }
    }
  }
}

async function saveProject(page: import('@playwright/test').Page) {
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save Project' }).click()
  const download = await downloadPromise
  const path = await download.path()
  if (!path) throw new Error('Expected the project export to be downloaded')
  return readFile(path, 'utf8')
}

async function uploadProject(
  page: import('@playwright/test').Page,
  path: string,
  contents: string,
) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, contents)
  try {
    await page.getByLabel('Load project file').setInputFiles(path)
    await expect(page.locator('p.job-status')).toContainText(
      /Project loaded successfully|Project load failed:/,
      { timeout: 60_000 },
    )
  } finally {
    await unlink(path)
  }
}

test('progression controls enforce aggregate budgets before allocation', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Configure progression' }).click()
  await page.getByLabel('Required objective count').fill('16')
  await page.getByLabel('Optional objective count').fill('16')
  await expect(
    page.getByLabel('Dependency target', { exact: true }).locator('option'),
  ).toHaveCount(32)

  await page.getByLabel('Required objective count').fill('17')
  await expect(page.getByRole('alert')).toContainText(
    'at most 32 total objectives',
  )
  await expect(page.getByLabel('Required objective count')).toHaveValue('16')

  await page.getByLabel('ordinary portal count').fill('32')
  await page.getByLabel('secret portal count').fill('32')
  await page.getByLabel('permanently-inaccessible portal count').fill('32')
  await page.getByLabel('subgoal-dependent portal count').fill('32')
  await expect(page.getByLabel('ordinary portal count')).toHaveValue('32')
  await page.getByLabel('subgoal-dependent portal count').fill('33')
  await expect(page.getByRole('alert')).toContainText(
    'at most 128 total portals',
  )
  await expect(page.getByLabel('subgoal-dependent portal count')).toHaveValue(
    '32',
  )

  const overBudgetDependencies = {
    schemaVersion: 1,
    mode: 'ordered',
    anchors: [{ id: 'goal-anchor', kind: 'objective-location' }],
    objectives: [
      {
        id: 'goal',
        anchorId: 'goal-anchor',
        required: true,
        dependencies: Array.from({ length: 513 }, () => 'goal'),
      },
    ],
    portals: [],
    exitDependencies: [],
  }
  await page.getByText('Advanced JSON compatibility').click()
  await page
    .getByLabel('Progression configuration JSON')
    .fill(JSON.stringify(overBudgetDependencies))
  await expect(page.getByRole('alert')).toContainText(
    'at most 512 explicit dependency relationships',
  )
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.locator('p.job-status')).toContainText(
    'Progression resource limit exceeded',
  )
  await expect(page.locator('p.job-status')).not.toContainText(
    /unsolvable|Generation complete/i,
  )
  await expect(page.getByText(/^Rendered maze:/)).toHaveCount(0)
})

test('all portal types map deterministically to a generated physical candidate', async ({
  page,
}, testInfo) => {
  test.setTimeout(1_800_000)
  await page.goto('/')
  await page.getByLabel('Design width').fill('40')
  await page.getByLabel('Design depth').fill('40')
  await page.getByLabel('Seed mode').selectOption('fixed')
  await page.getByLabel('Fixed seed').fill('maze-default')
  await page.getByLabel('Minimum topology nodes').fill('300')
  await page
    .getByLabel('Generation strategy')
    .selectOption('optimize-preferences')
  await page.getByLabel('Optimization effort').selectOption('balanced')
  await page.getByRole('button', { name: 'Configure progression' }).click()
  await page.getByLabel('Required objective count').fill('1')
  for (const type of [
    'ordinary',
    'secret',
    'permanently-inaccessible',
    'subgoal-dependent',
  ]) {
    await page.getByLabel(`${type} portal count`).fill('1')
  }
  await page
    .getByLabel('Dependency target', { exact: true })
    .selectOption('portal:portal-subgoal-dependent-1')
  await page
    .getByLabel(
      'Portal: portal-subgoal-dependent-1 depends on objective-required-1',
    )
    .check()
  const firstStart = Date.now()
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.locator('p.job-status')).toContainText(
    'Generation complete',
    {
      timeout: 840_000,
    },
  )
  testInfo.annotations.push({
    type: 'first-generation-ms',
    description: String(Date.now() - firstStart),
  })

  await expect(
    page.locator('dl[aria-label="Achieved structural metrics"]'),
  ).toBeVisible()
  const firstProjectText = await saveProject(page)
  const firstProject = JSON.parse(firstProjectText) as SavedProject
  expect(firstProject.snapshot.progressionInput.status).toBe('configured')
  expect(firstProject.snapshot.config.strategy).toBe('optimize-preferences')
  expect(
    firstProject.snapshot.progressionInput.configuration?.portals.map(
      ({ type }) => type,
    ),
  ).toEqual([
    'ordinary',
    'secret',
    'permanently-inaccessible',
    'subgoal-dependent',
  ])
  expect(firstProject.candidate.geometry.portals).toHaveLength(4)
  expect(firstProject.candidate.metadata.verificationProvenance).toMatchObject({
    candidateId: firstProject.candidate.metadata.id,
  })
  expect(
    firstProject.candidate.metadata.verificationProvenance
      ?.progressionFingerprint,
  ).toBeTruthy()
  expect(
    firstProject.candidate.metadata.verificationProvenance
      ?.anchorMappingFingerprint,
  ).toBeTruthy()
  expect(
    firstProject.candidate.progression?.provenance?.anchorMappings
      .filter(({ kind }) => kind === 'portal-location')
      .map(({ portalId }) => portalId)
      .sort(),
  ).toEqual(firstProject.candidate.geometry.portals.map(({ id }) => id).sort())
  expect(
    firstProject.candidate.geometry.portals.map(({ type }) => type).sort(),
  ).toEqual(
    [
      'ordinary',
      'secret',
      'permanently-inaccessible',
      'subgoal-dependent',
    ].sort(),
  )
  expect(
    new Set(
      firstProject.candidate.geometry.portals.map(
        ({ position }) => `${position.x},${position.y}`,
      ),
    ).size,
  ).toBe(4)

  const secondStart = Date.now()
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.locator('p.job-status')).toContainText(
    'Generation complete',
    { timeout: 840_000 },
  )
  testInfo.annotations.push({
    type: 'second-generation-ms',
    description: String(Date.now() - secondStart),
  })
  const secondProject = JSON.parse(await saveProject(page)) as SavedProject
  expect(secondProject.candidate.metadata.id).toBe(
    firstProject.candidate.metadata.id,
  )
  expect(secondProject.candidate.geometry.portals).toEqual(
    firstProject.candidate.geometry.portals,
  )
  expect(secondProject.candidate.progression).toEqual(
    firstProject.candidate.progression,
  )
  expect(secondProject.candidate.metadata.verificationProvenance).toEqual(
    firstProject.candidate.metadata.verificationProvenance,
  )
})

test('both wall-toggle modes preserve verified evidence through project round trips', async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000)
  await page.goto('/')
  await page.getByLabel('Design width').fill('60')
  await page.getByLabel('Seed mode').selectOption('fixed')
  await page.getByLabel('Fixed seed').fill('v1-wall-toggle-browser-acceptance')
  await page.getByLabel('Minimum topology nodes').fill('24')
  await page.getByRole('button', { name: 'Configure progression' }).click()

  for (const mode of ['single-wall-addition', 'single-wall-removal']) {
    await page.getByLabel('Solvability mode').selectOption(mode)
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await expect(page.locator('p.job-status')).toContainText(
      'Generation complete',
      { timeout: 60_000 },
    )
    await expect(page.getByText(/Toggle pair verified:/)).toBeVisible()
    await expect(page.getByLabel('Designated wall')).toBeEnabled()
    await page.getByLabel('Designated wall').check()
    await expect(
      page.locator('[aria-label="Designated wall overlay"] line'),
    ).toHaveCount(1)

    const projectText = await saveProject(page)
    const project = JSON.parse(projectText) as SavedProject
    expect(project.snapshot.config.solvabilityMode).toBe(mode)
    expect(project.candidate.togglePair).toMatchObject({
      withWall: { verification: { status: 'unsolvable' } },
      withoutWall: { verification: { status: 'solvable' } },
    })
    await uploadProject(
      page,
      testInfo.outputPath(`wall-toggle-${mode}.maze.json`),
      projectText,
    )
    await expect(page.locator('p.job-status')).toContainText(
      'Project loaded successfully',
      { timeout: 60_000 },
    )
    await expect(page.getByText(/Toggle pair verified:/)).toBeVisible()
  }
})

test('navigation-only completion reports progression analyses as unavailable', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Seed mode').selectOption('fixed')
  await page.getByLabel('Fixed seed').fill('v1-navigation-only-unavailable')
  await page.getByLabel('Minimum topology nodes').fill('16')
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.locator('p.job-status')).toContainText(
    'Generation complete',
    { timeout: 60_000 },
  )
  await expect(
    page.getByText(/^Verification: solvable \(navigation-reachability\)$/),
  ).toBeVisible()
  await expect(
    page.getByText(
      'Candidate analysis unavailable: Explicit progression configuration is required.',
    ),
  ).toBeVisible()
  await expect(page.getByLabel('Completion route')).toBeDisabled()
  await expect(page.getByLabel('Difficulty candidates')).toBeDisabled()
  await expect(
    page.locator('[aria-label="Verified completion route"]'),
  ).toHaveCount(0)
  await expect(
    page.locator('[aria-label="Difficulty candidate overlay"]'),
  ).toHaveCount(0)
})

test('project import is atomic and sharing reconstructs the selected candidate', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) =>
          sessionStorage.setItem('test-share-link', value),
      },
    })
  })
  await page.goto('/')
  await page.getByLabel('Seed mode').selectOption('fixed')
  await page.getByLabel('Fixed seed').fill('v1-optimized-share-roundtrip')
  await page.getByLabel('Minimum topology nodes').fill('16')
  await page
    .getByLabel('Generation strategy')
    .selectOption('optimize-preferences')
  await page.getByLabel('Optimization effort').selectOption('fast')
  await page.getByRole('button', { name: 'Configure progression' }).click()
  await page.getByLabel('Required objective count').fill('2')
  await page.getByText('Advanced JSON compatibility').click()
  await page.getByLabel('Progression configuration JSON').fill(
    JSON.stringify({
      schemaVersion: 1,
      mode: 'ordered',
      anchors: [
        { id: 'imported-goal-a-anchor', kind: 'objective-location' },
        { id: 'imported-goal-b-anchor', kind: 'objective-location' },
      ],
      objectives: [
        {
          id: 'imported-goal-a',
          anchorId: 'imported-goal-a-anchor',
          required: true,
          dependencies: ['imported-goal-b'],
        },
        {
          id: 'imported-goal-b',
          anchorId: 'imported-goal-b-anchor',
          required: true,
          dependencies: [],
        },
      ],
      portals: [],
      exitDependencies: [],
      orderedRequiredObjectiveIds: ['imported-goal-b', 'imported-goal-a'],
    }),
  )
  await page
    .getByLabel('Required objective at position 1')
    .selectOption('imported-goal-a')
  await page
    .getByLabel('Required objective at position 1')
    .selectOption('imported-goal-b')
  expect(
    JSON.parse(
      await page.getByLabel('Progression configuration JSON').inputValue(),
    ).orderedRequiredObjectiveIds,
  ).toEqual(['imported-goal-b', 'imported-goal-a'])
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(page.locator('p.job-status')).toContainText(
    'Generation complete',
    { timeout: 60_000 },
  )
  const renderedMaze = page.getByText(/^Rendered maze: candidate-/)
  const renderedText = await renderedMaze.textContent()
  if (!renderedText) throw new Error('Expected a rendered candidate')
  const candidateId = renderedText.replace('Rendered maze: ', '')
  await expect(
    page.locator('dl[aria-label="Achieved structural metrics"] dd').filter({
      hasText: candidateId,
    }),
  ).toBeVisible()

  const projectText = await saveProject(page)
  const project = JSON.parse(projectText) as SavedProject
  expect(
    project.snapshot.progressionInput.configuration?.objectives.map(
      ({ id }) => id,
    ),
  ).toEqual(['imported-goal-a', 'imported-goal-b'])
  expect(
    project.snapshot.progressionInput.configuration
      ?.orderedRequiredObjectiveIds,
  ).toEqual(['imported-goal-b', 'imported-goal-a'])
  await uploadProject(page, testInfo.outputPath('valid.maze.json'), projectText)
  await expect(page.locator('p.job-status')).toContainText(
    'Project loaded successfully',
    { timeout: 60_000 },
  )
  await expect(renderedMaze).toHaveText(renderedText)

  await page.getByLabel('Required objective count').fill('1')
  const reducedConfiguration = JSON.parse(
    await page.getByLabel('Progression configuration JSON').inputValue(),
  ) as {
    objectives: Array<{ id: string; dependencies: string[] }>
  }
  expect(reducedConfiguration.objectives).toHaveLength(1)
  expect(reducedConfiguration.objectives[0]).toMatchObject({
    id: 'imported-goal-a',
    dependencies: [],
  })

  const tampered = JSON.parse(projectText) as SavedProject
  if (tampered.candidate.geometry.walls.length === 0) {
    throw new Error('Expected physical walls in the exported candidate')
  }
  tampered.candidate.geometry.walls[0].thicknessMeters = 0
  await uploadProject(
    page,
    testInfo.outputPath('tampered.maze.json'),
    JSON.stringify(tampered),
  )
  await expect(page.locator('p.job-status')).toContainText(
    'Project load failed:',
    { timeout: 60_000 },
  )
  await expect(renderedMaze).toHaveText(renderedText)

  await page.getByRole('button', { name: 'Copy Share Link' }).click()
  await expect(page.locator('p.job-status')).toContainText('Share link copied')
  const shareUrl = await page.evaluate(() =>
    sessionStorage.getItem('test-share-link'),
  )
  if (!shareUrl) throw new Error('Expected a copied reconstruction link')
  const sharedPage = await page.context().newPage()
  await sharedPage.goto(shareUrl)
  await expect(sharedPage.locator('p.job-status')).toContainText(
    'Generation complete',
    { timeout: 60_000 },
  )
  await expect(
    sharedPage.getByText(`Rendered maze: ${candidateId}`),
  ).toBeVisible()
})
