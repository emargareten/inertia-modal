import { closeTask, expect, holdBack, openTask, taskList, taskPanel, test } from './example.js'

const show = (page, status) => page.getByRole('group', { name: 'Show' }).getByText(status).click()

// Waits for the deferred counts, since Inertia may load two pages at once when another answer
// arrives together with a page of the list.
const scrollToEnd = async (page, count) => {
  await expect(page.getByText('Counting tasks…')).toHaveCount(0)
  await taskList(page).last().scrollIntoViewIfNeeded()
  await expect(taskList(page)).toHaveCount(count)
}

test('the list keeps loading behind a modal, and stays as it is when that closes', async ({ page }) => {
  await page.goto('/tasks')
  await scrollToEnd(page, 30)
  await openTask(page, 'Set up the coffee machine')
  await scrollToEnd(page, 45)

  // Closing the modal loads the list again, which may never show in between.
  await page.evaluate(() => {
    const count = () => document.querySelectorAll('main li').length

    window.position = window.scrollY
    window.fewest = count()
    new MutationObserver(() => {
      window.fewest = Math.min(window.fewest, count())
    }).observe(document.querySelector('main'), { childList: true, subtree: true })
  })

  const lastPage = page.waitForResponse((response) => new URL(response.url()).searchParams.get('page') === '3')

  await closeTask(page)
  await lastPage

  await expect(page).toHaveURL('/tasks')
  await expect(taskList(page)).toHaveCount(45)
  expect(await page.evaluate(() => [window.fewest, window.scrollY - window.position])).toEqual([45, 0])
})

test('cancelling a form shows the list as it is, without a request', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Add a task' })
  const requests = []

  await page.goto('/tasks')
  await scrollToEnd(page, 30)
  await page.getByRole('link', { name: 'Add task' }).click()
  await expect(dialog.getByLabel('Title')).toBeVisible()

  page.on('request', (request) => 'x-inertia' in request.headers() && requests.push(request.url()))
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL('/tasks')
  await expect(taskList(page)).toHaveCount(30)
  expect(requests).toEqual([])

  await scrollToEnd(page, 45)
  await page.goBack()
  await expect(page).not.toHaveURL(/tasks/)
})

test('the page behind a modal can be filtered', async ({ page }) => {
  await page.goto('/tasks')
  await openTask(page, 'Open the doors')
  await page.getByLabel('Search tasks').fill('oven')

  await expect(taskList(page)).toHaveText([/Order the deck oven/, /Measure the kitchen for the deck oven/])
  await expect(taskPanel(page)).toBeVisible()

  await closeTask(page)

  await expect(page).toHaveURL(/\/tasks\?.*search=oven/)
  await expect(page.getByLabel('Search tasks')).toHaveValue('oven')
  await expect(taskList(page)).toHaveCount(2)
})

test('the last filter wins when an earlier one takes longer', async ({ page }) => {
  await page.goto('/tasks')

  const open = await holdBack(page, (url) => url.searchParams.get('status') === 'open')

  await show(page, 'Open')
  await open.requested
  await show(page, 'Done')
  await expect(taskList(page)).toHaveCount(12)
  await open.release()

  await expect(taskList(page)).toHaveCount(12)
  await expect(page).toHaveURL(/status=done/)
})

test('a page that is still loading does not end up in the filtered list', async ({ page }) => {
  await page.goto('/tasks')

  const nextPage = await holdBack(page, (url) => url.searchParams.get('page') === '2')

  await taskList(page).last().scrollIntoViewIfNeeded()
  await nextPage.requested
  await show(page, 'Done')
  await expect(taskList(page)).toHaveCount(12)
  await nextPage.release()

  await expect(taskList(page)).toHaveCount(12)
})

test('a filter is not lost when a modal opens before it has loaded', async ({ page }) => {
  await page.goto('/tasks')

  const done = await holdBack(page, (url) => url.searchParams.get('status') === 'done')

  await show(page, 'Done')
  await done.requested
  await openTask(page, 'Open the doors')
  await done.release()

  await expect(taskList(page)).toHaveCount(12)

  await closeTask(page)

  await expect(page).toHaveURL(/\/tasks\?.*status=done/)
  await expect(taskList(page)).toHaveCount(12)
})

test('a filtered list loads its own pages', async ({ page }) => {
  await page.goto('/tasks')
  await scrollToEnd(page, 30)
  await show(page, 'Open')
  await expect(taskList(page)).toHaveCount(15)
  await scrollToEnd(page, 30)
  await scrollToEnd(page, 33)

  await expect(taskList(page).last()).toContainText('Paint the front door')
})

test('a filtered list starts over after scrolling up from a later page', async ({ page }) => {
  await page.goto('/tasks?page=2')
  await expect(taskList(page)).toHaveCount(30)
  await show(page, 'Open')
  await expect(taskList(page)).toHaveCount(15)
  await scrollToEnd(page, 30)
  await scrollToEnd(page, 33)

  await expect(taskList(page).last()).toContainText('Paint the front door')
})
