import { closeTask, expect, holdBack, openTask, taskList, taskPanel, test } from './example.js'

const isList = (url, request) => url.pathname === '/tasks' && 'x-inertia' in request.headers()

test('a modal shows before the page behind it, and stays as it is when that arrives', async ({ page }) => {
  const list = await holdBack(page, isList)
  const comment = taskPanel(page).getByLabel('Comment')

  await page.goto('/tasks/45')
  await list.requested

  await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()
  await expect(page.locator('main')).toHaveCount(0)

  // The comments load later, but do not wait for the page.
  await expect(taskPanel(page)).toContainText('No comments on this task.')
  await comment.fill('See you all')
  await list.release()

  await expect(taskList(page)).toHaveCount(15)
  await expect(page.getByText('33 open, 12 done, 15 unread')).toBeVisible()
  await expect(comment).toBeFocused()
  await comment.press('End')
  await comment.pressSequentially(' at seven.')
  await expect(comment).toHaveValue('See you all at seven.')
  await expect(page).toHaveURL('/tasks/45')
})

test('the form of a modal can be sent before the page behind it arrives', async ({ page }) => {
  const list = await holdBack(page, isList)

  await page.goto('/tasks/45')
  await taskPanel(page).getByLabel('Comment').fill('See you all at seven.')
  await taskPanel(page).getByRole('button', { name: 'Add comment' }).click()

  await expect(taskPanel(page).getByRole('listitem')).toContainText('See you all at seven.')

  await list.release()

  await expect(taskList(page)).toHaveCount(15)
  await expect(taskPanel(page).getByRole('listitem')).toContainText('See you all at seven.')
})

test('a modal can close before the page behind it arrives', async ({ page }) => {
  const list = await holdBack(page, isList)
  const requests = []

  await page.goto('/people')
  page.on('request', (request) => {
    // The list loads its deferred props as well.
    if (isList(new URL(request.url()), request) && !('x-inertia-partial-data' in request.headers())) {
      requests.push(request.url())
    }
  })
  await page.goto('/tasks/45')
  await list.requested
  await closeTask(page)
  await list.release()

  await expect(taskList(page)).toHaveCount(15)
  await expect(taskPanel(page)).toHaveCount(0)
  await expect(page).toHaveURL('/tasks')
  expect(requests).toHaveLength(1)

  await page.goBack()
  await expect(page).toHaveURL('/people')
})

test('going back to a modal that was left early loads the page behind it', async ({ page }) => {
  const list = await holdBack(page, isList)
  const dialog = page.getByRole('dialog', { name: 'Edit task' })

  await page.goto('/tasks/45')
  await list.requested
  await taskPanel(page).getByRole('link', { name: 'Edit' }).click()
  await expect(dialog.getByLabel('Title')).toHaveValue('Open the doors')
  await page.goBack()
  await expect(taskPanel(page)).toBeVisible()
  await list.release()

  await expect(taskList(page)).toHaveCount(15)
  await expect(taskPanel(page)).toBeVisible()
  await expect(dialog).toHaveCount(0)
})

test('a refresh keeps the scroll position of the page behind the modal', async ({ page }) => {
  await page.goto('/tasks')
  await taskList(page).nth(9).getByRole('link').click()
  await expect(taskPanel(page)).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 240))
  // Inertia waits a moment before it remembers the position.
  await expect.poll(() => page.evaluate(() => window.history.state.documentScrollPosition?.top)).toBe(240)

  const list = await holdBack(page, isList)

  await page.reload()
  await list.requested
  await expect(taskPanel(page)).toBeVisible()
  await list.release()

  await expect(taskList(page)).toHaveCount(15)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(240)
})

test('the browser goes to a page behind the modal that is not an Inertia page', async ({ page }) => {
  await page.goto('/people')
  await page.route('/tasks', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Please sign in</h1>' }))
  await page.goto('/tasks/45')

  await expect(page.getByRole('heading', { name: 'Please sign in' })).toBeVisible()
  await expect(page).toHaveURL('/tasks')

  await page.goBack()
  await expect(page).toHaveURL('/people')
})

test('a message for a modal that is opened directly shows once the page is there', async ({ page }) => {
  await page.goto('/tasks/45')

  // Requests that are still loading would write their older copy of the session back.
  await expect(taskPanel(page)).toContainText('No comments on this task.')
  await expect(page.getByText('33 open, 12 done, 15 unread')).toBeVisible()

  // Leaves the message in the session, as when a form sends the user to another site and back.
  await page.evaluate(() => fetch('/tasks/45', {
    method: 'PUT',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      'X-XSRF-TOKEN': decodeURIComponent(document.cookie.match(/XSRF-TOKEN=([^;]+)/)[1]),
    },
    body: JSON.stringify({ title: 'Open the doors', assignee_id: 1 }),
  }))

  const list = await holdBack(page, isList)

  await page.reload()
  await list.requested
  await expect(taskPanel(page)).toBeVisible()
  await list.release()

  await expect(page.getByRole('status')).toHaveText('Task saved')
})

test('a refresh keeps the page and the modal beneath a modal', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Priya Raman' })
  // Not by its role, since a dialog hides the page behind it from screen readers.
  const people = page.getByText('Who’s doing what')

  await page.goto('/people')
  await page.getByRole('link', { name: 'Priya Raman' }).click()
  await dialog.getByRole('link', { name: 'Open the doors' }).click()
  await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()

  // Also a second time, when the modal was already opened directly.
  for (let refreshes = 0; refreshes < 2; refreshes++) {
    await page.reload()
    await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()
    await expect(people).toBeVisible()
    await expect(page).toHaveURL('/tasks/45')
  }

  await closeTask(page)
  await expect(dialog.getByRole('heading', { name: 'Priya Raman' })).toBeVisible()
  await expect(page).toHaveURL('/people/5')

  await page.reload()
  await expect(people).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL('/people')
})

test('a redirect can open a modal with its own page behind it', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Add a task' })
  const requests = []

  await page.route('/invitations/6', (route) => route.continue({ url: new URL('/login', page.url()).href }))
  await page.goto('/people')
  page.on('request', (request) => requests.push(request.resourceType()))
  await page.getByRole('button', { name: 'Accept it for them' }).click()

  await expect(dialog.getByRole('heading')).toBeVisible()
  await expect(page).toHaveURL('/tasks/create')
  await expect(taskList(page)).toHaveCount(15)
  expect(requests).not.toContain('document')

  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL('/tasks')
})

test('the layout knows the URL of the page behind a modal', async ({ page }) => {
  // Not by its role, since a dialog hides the page behind it from screen readers.
  const current = page.locator('nav [aria-current=page]')
  const heading = page.getByRole('heading', { name: 'Add a task' })

  await page.goto('/people')
  await page.getByRole('link', { name: 'Add task' }).click()
  await expect(heading).toBeVisible()
  await expect(page).toHaveURL('/tasks/create')
  await expect(current).toHaveText('People')

  await page.reload()
  await expect(heading).toBeVisible()
  await expect(current).toHaveText('People')
})

test('a refresh keeps the filter of the page behind the modal', async ({ page }) => {
  await page.goto('/tasks?search=doors')
  await expect(taskList(page)).toHaveCount(1)
  await openTask(page, 'Open the doors')
  await page.reload()

  await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()
  await expect(taskList(page)).toHaveCount(1)

  // Another one, while the modal is open.
  await page.getByLabel('Search tasks').fill('the')
  await expect(taskList(page)).not.toHaveCount(1)

  const count = await taskList(page).count()

  await page.reload()
  await expect(page.getByLabel('Search tasks')).toHaveValue('the')
  await expect(taskList(page)).toHaveCount(count)
  await closeTask(page)

  await expect(page).toHaveURL(/\/tasks\?.*search=the/)
  await expect(taskList(page)).toHaveCount(count)
})

test('a modal that loads in full after a deploy opens over the page on the screen', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Priya Raman' })
  const isTask = (url) => url.pathname === '/tasks/45'

  await page.goto('/people')
  await page.getByRole('link', { name: 'Priya Raman' }).click()
  await expect(dialog.getByRole('heading', { name: 'Priya Raman' })).toBeVisible()

  await page.route(isTask, (route) => route.fulfill({
    status: 409,
    headers: { 'X-Inertia-Location': route.request().url(), 'X-Inertia-Version': 'new' },
  }), { times: 1 })

  const loaded = page.waitForEvent('load')

  await dialog.getByRole('link', { name: 'Open the doors' }).click()
  await loaded

  await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Who’s doing what' })).toBeVisible()
  await closeTask(page)
  await expect(dialog.getByRole('heading', { name: 'Priya Raman' })).toBeVisible()
})

test('a modal forgets the page behind it when that no longer loads', async ({ page }) => {
  await page.goto('/people')
  await page.getByRole('link', { name: 'Priya Raman' }).click()
  await page.getByRole('dialog').getByRole('link', { name: 'Open the doors' }).click()
  await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()

  await page.route('/people', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Please sign in</h1>' }))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Please sign in' })).toBeVisible()

  await page.goto('/tasks/45')
  await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()
  await expect(taskList(page)).toHaveCount(15)
})
