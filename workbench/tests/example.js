import { test as base, expect } from '@playwright/test'
import { copyFileSync } from 'node:fs'
import { sampleData, servers } from './servers.js'

export { expect }

/**
 * Runs every test in both frameworks, with fresh sample data.
 */
export const test = base.extend({
  framework: ['vue', { option: true }],

  baseURL: async ({}, use, { parallelIndex }) => {
    await use(`http://localhost:${servers[parallelIndex].port}`)
  },

  page: async ({ page, framework }, use, { parallelIndex }) => {
    const errors = []

    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      // Chrome reports the answer of a server that has new assets as an error.
      if (['error', 'warning'].includes(message.type()) && !message.text().includes('409 (Conflict)')) {
        errors.push(message.text())
      }
    })

    copyFileSync(sampleData, servers[parallelIndex].database)
    // Sets the cookie that chooses the framework.
    await page.request.get(`/framework/${framework}`)

    await use(page)

    expect(errors).toEqual([])
  },
})

/**
 * Holds back the answers to the requests that match, until the test releases them. That way
 * a test decides which answer comes last.
 */
export const holdBack = async (page, matches) => {
  const released = Promise.withResolvers()
  const requested = Promise.withResolvers()
  const answers = []

  const answer = async (route) => {
    await released.promise

    try {
      await route.fulfill({ response: await route.fetch() })
    } catch {
      // The page has cancelled the request, or the test has ended.
    }
  }

  await page.route(() => true, (route) => {
    const request = route.request()

    if (!matches(new URL(request.url()), request)) {
      return route.fallback()
    }

    answers.push(answer(route))
    requested.resolve()
  })

  return {
    requested: requested.promise,
    release: async () => {
      released.resolve()
      await Promise.all(answers)
      // Gives the page time to show an answer that it should have ignored.
      await page.waitForTimeout(300)
    },
  }
}

// Not by role, since a dialog hides the page behind it from those.
export const taskList = (page) => page.locator('main li')
export const taskPanel = (page) => page.getByRole('complementary', { name: 'Task' })

export const openTask = async (page, title) => {
  await taskList(page).filter({ hasText: title }).getByRole('link').click()
  await expect(taskPanel(page).getByRole('heading', { name: title })).toBeVisible()
}

export const closeTask = async (page) => {
  await taskPanel(page).getByRole('button', { name: 'Close' }).click()
  await expect(taskPanel(page)).toBeHidden()
}
